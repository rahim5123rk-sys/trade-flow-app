// supabase/functions/notify-new-job/index.ts
// Sends push notifications when a new job is created:
//  - the assigned worker(s) get "New job assigned"
//  - company admins get "New job added"
// The creator is never notified about their own action.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const authHeader = req.headers.get('Authorization');
  const token = authHeader?.replace('Bearer ', '');
  if (!token) return new Response('Unauthorized', { status: 401 });

  let jobId: string;
  try {
    const body = await req.json();
    jobId = body.jobId;
    if (!jobId || typeof jobId !== 'string') {
      return new Response('Bad Request: jobId required', { status: 400 });
    }
  } catch {
    return new Response('Bad Request: invalid JSON', { status: 400 });
  }

  const supabaseUser = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  );

  const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
  if (authError || !user) return new Response('Unauthorized', { status: 401 });

  const { data: callerProfile } = await supabaseAdmin
    .from('profiles')
    .select('company_id, display_name')
    .eq('id', user.id)
    .single();
  if (!callerProfile) return new Response('Profile not found', { status: 404 });

  // Verify the job belongs to the caller's company.
  const { data: job } = await supabaseAdmin
    .from('jobs')
    .select('title, company_id, assigned_to')
    .eq('id', jobId)
    .single();

  if (!job || job.company_id !== callerProfile.company_id) {
    return new Response('Forbidden', { status: 403 });
  }

  const assignedIds: string[] = Array.isArray(job.assigned_to) ? job.assigned_to : [];
  const creatorName = callerProfile.display_name ?? 'A team member';

  // Pull every profile in the company we might notify (admins + assigned workers).
  const { data: members } = await supabaseAdmin
    .from('profiles')
    .select('id, push_token, role')
    .eq('company_id', callerProfile.company_id);

  const messages: Record<string, unknown>[] = [];
  const seen = new Set<string>();

  for (const m of members ?? []) {
    if (!m.push_token) continue;
    if (m.id === user.id) continue; // never notify the creator
    if (seen.has(m.id)) continue;

    const isAssigned = assignedIds.includes(m.id);
    const isAdmin = m.role === 'admin';
    if (!isAssigned && !isAdmin) continue;

    seen.add(m.id);
    messages.push({
      to: m.push_token,
      title: isAssigned ? 'New job assigned' : 'New job added',
      body: isAssigned
        ? `You have a new job: ${job.title}`
        : `${creatorName} added a new job: ${job.title}`,
      data: { type: 'new_job', jobId },
      sound: 'default',
      channelId: 'jobs',
    });
  }

  // Expo accepts an array of messages in one request.
  if (messages.length > 0) {
    await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
  }

  return new Response(JSON.stringify({ notified: messages.length }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
