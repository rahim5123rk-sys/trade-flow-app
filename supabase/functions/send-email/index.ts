import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { Resend } from "npm:resend@2.0.0"
import { appCorsHeadersFor } from "../_shared/app-cors.ts"

const resend = new Resend(Deno.env.get('RESEND_API_KEY'))

// Admin client for writing email_events (bypasses RLS)
const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
)

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_RECIPIENTS = 5

serve(async (req) => {
  // Per-request, because the allowed origin is echoed from the caller. The
  // previous module-level constant pinned it to SUPABASE_URL, which no browser
  // ever sends, so every call from the website failed its preflight.
  const corsHeaders = appCorsHeadersFor(req)

  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders,
      status: 200,
    })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 405,
    })
  }

  // ── Auth verification (handles both HS256 and ES256 JWT algorithms) ──
  const authHeader = req.headers.get('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 401,
    })
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: authHeader } } }
  )

  let user
  try {
    const { data, error: authError } = await supabase.auth.getUser()
    if (authError || !data.user) {
      throw new Error(authError?.message || 'No user found')
    }
    user = data.user
  } catch (err: any) {
    return new Response(JSON.stringify({ error: 'Auth failed', details: err.message, url: Deno.env.get('SUPABASE_URL') ? 'set' : 'missing', key: Deno.env.get('SUPABASE_ANON_KEY') ? 'set' : 'missing' }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 401,
    })
  }

  // ── Input validation ──
  try {
    const { to, subject, html, pdfBase64, attachmentName, fromName, bcc, documentId } = await req.json()

    // Validate attachment size (5MB limit)
    if (pdfBase64 && typeof pdfBase64 === 'string' && pdfBase64.length > 5_000_000) {
      return new Response(
        JSON.stringify({ error: 'Attachment too large (max 5MB)' }),
        { status: 413, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Validate and sanitize recipients
    const recipients = (Array.isArray(to) ? to : typeof to === 'string' ? [to] : [])
      .map((e: unknown) => typeof e === 'string' ? e.trim().toLowerCase() : '')
      .filter((e: string) => EMAIL_REGEX.test(e))

    if (!recipients.length) {
      return new Response(JSON.stringify({ error: 'No valid recipient email addresses' }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      })
    }

    if (recipients.length > MAX_RECIPIENTS) {
      return new Response(JSON.stringify({ error: `Maximum ${MAX_RECIPIENTS} recipients allowed` }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      })
    }

    if (!subject || typeof subject !== 'string' || subject.trim().length === 0) {
      return new Response(JSON.stringify({ error: 'Subject is required' }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      })
    }

    if (!html || typeof html !== 'string' || html.trim().length === 0) {
      return new Response(JSON.stringify({ error: 'HTML body is required' }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      })
    }

    const senderName = (typeof fromName === 'string' && fromName.trim()) ? fromName.trim() : 'GasPilot'

    // Sanitize BCC recipients
    const bccRecipients = (Array.isArray(bcc) ? bcc : [])
      .map((e: unknown) => typeof e === 'string' ? e.trim().toLowerCase() : '')
      .filter((e: string) => EMAIL_REGEX.test(e))

    const sendResult: any = await resend.emails.send({
      from: `${senderName} <info@gaspilotapp.com>`,
      to: recipients,
      ...(bccRecipients.length ? { bcc: bccRecipients } : {}),
      subject: subject.trim(),
      html: html,
      attachments: pdfBase64
        ? [
            {
              filename: attachmentName || 'gas-safety-certificate.pdf',
              content: pdfBase64,
            },
          ]
        : undefined,
    })

    // Resend SDK v2.x returns { data: { id }, error } instead of throwing or
    // returning { id } directly. Read the nested id but fall back to the
    // flat shape in case the SDK is ever pinned back to v1.
    const resendId: string | undefined = sendResult?.data?.id ?? sendResult?.id
    const sendError = sendResult?.error

    if (sendError) {
      console.error('[send-email] Resend returned error:', sendError)
      return new Response(
        JSON.stringify({ error: sendError?.message || 'Email send failed', details: sendError }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 },
      )
    }

    // Store one email_event row per recipient so the webhook can match
    // delivered/opened events back to this email via resend_message_id.
    if (documentId && resendId) {
      try {
        const rows = recipients.map((r: string) => ({
          document_id: documentId,
          resend_message_id: resendId,
          recipient: r,
          status: 'sent',
        }))
        const { error: insertError } = await supabaseAdmin.from('email_events').insert(rows)
        if (insertError) console.error('[send-email] email_events insert failed:', insertError)
      } catch (e) {
        console.error('[send-email] email_events insert threw:', e)
      }
    } else if (documentId && !resendId) {
      // Defensive: if we got a documentId but no resend id, log loudly —
      // otherwise the row would be orphaned and the webhook can't update it.
      console.warn('[send-email] No resend message id in response — tracker stuck on Sent. Response:', sendResult)
    }

    return new Response(JSON.stringify({ id: resendId, ...sendResult }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown email error'
    return new Response(JSON.stringify({ error: message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    })
  }
})
