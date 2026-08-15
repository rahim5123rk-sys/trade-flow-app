import {Ionicons} from '@expo/vector-icons';
import {CameraView, useCameraPermissions} from 'expo-camera';
import React, {useRef, useState} from 'react';
import {ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {useAppTheme} from '../src/context/ThemeContext';
import {UI} from '../constants/theme';

// On-device OCR is an optional native module. Loading it lazily means the
// barcode path still works if the module isn't present (e.g. in Expo Go or a
// build that predates it) — we just fall back to manual entry for the photo path.
async function recognizeText(uri: string): Promise<string[]> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@react-native-ml-kit/text-recognition');
    const TextRecognition = mod.default || mod;
    const result = await TextRecognition.recognize(uri);
    const lines: string[] = [];
    for (const block of result?.blocks ?? []) {
      for (const line of block?.lines ?? []) {
        if (line?.text) lines.push(String(line.text).trim());
      }
    }
    if (lines.length === 0 && result?.text) {
      return String(result.text).split(/\r?\n/).map((l: string) => l.trim()).filter(Boolean);
    }
    return lines.filter(Boolean);
  } catch {
    return [];
  }
}

// Serial numbers are typically 4+ character alphanumeric tokens. Rank candidate
// lines so the most serial-like ones surface first.
function rankSerialCandidates(lines: string[]): string[] {
  const cleaned = Array.from(new Set(lines.map((l) => l.trim()).filter((l) => l.length >= 3)));
  return cleaned.sort((a, b) => serialScore(b) - serialScore(a));
}
function serialScore(s: string): number {
  const compact = s.replace(/\s/g, '');
  const hasDigit = /\d/.test(compact) ? 1 : 0;
  const alnumRatio = compact.length ? compact.replace(/[^a-zA-Z0-9]/g, '').length / compact.length : 0;
  const lengthScore = compact.length >= 6 && compact.length <= 20 ? 1 : 0;
  return hasDigit * 2 + alnumRatio + lengthScore;
}

interface Props {
  onResult: (value: string) => void;
  /** Optional accent for the button icon. */
  color?: string;
}

/**
 * A small button placed beside a "Serial number" field. Opens the camera to
 * scan a barcode/QR/data-matrix on the appliance data plate; if there's no
 * barcode, the engineer can snap a photo and pick the serial from OCR results.
 */
export default function SerialScanButton({onResult, color}: Props) {
  const {theme, isDark} = useAppTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'barcode' | 'ocr'>('barcode');
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<string[]>([]);
  const cameraRef = useRef<CameraView>(null);
  const handledRef = useRef(false);
  const accent = color || theme.brand.primary;

  const openScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) return;
    }
    handledRef.current = false;
    setCandidates([]);
    setMode('barcode');
    setOpen(true);
  };

  const finish = (value: string) => {
    const v = value.trim();
    if (v) onResult(v);
    setOpen(false);
  };

  const onBarcode = (result: {data: string}) => {
    if (handledRef.current) return;
    handledRef.current = true;
    finish(result.data);
  };

  const takePhotoForOcr = async () => {
    if (!cameraRef.current || busy) return;
    setBusy(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({quality: 0.7});
      const lines = photo?.uri ? await recognizeText(photo.uri) : [];
      const ranked = rankSerialCandidates(lines);
      if (ranked.length === 0) {
        setCandidates([]);
        setMode('ocr'); // show the "nothing found" state
      } else {
        setCandidates(ranked.slice(0, 8));
        setMode('ocr');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TouchableOpacity
        onPress={openScanner}
        accessibilityRole="button"
        accessibilityLabel="Scan serial number with camera"
        hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
        style={[styles.chip, {backgroundColor: accent + '1A', borderColor: accent + '40'}]}
        activeOpacity={0.7}
      >
        <Ionicons name="scan-outline" size={16} color={accent} />
        <Text style={[styles.chipText, {color: accent}]}>Scan</Text>
      </TouchableOpacity>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.modalRoot}>
          {mode === 'barcode' ? (
            <>
              <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                barcodeScannerSettings={{
                  barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'code93', 'datamatrix', 'upc_a', 'upc_e', 'itf14', 'pdf417'],
                }}
                onBarcodeScanned={onBarcode}
              />
              <View style={styles.overlay} pointerEvents="box-none">
                <View style={styles.reticle} />
                <Text style={styles.hint}>Point at the barcode on the data plate</Text>
                <View style={styles.bottomBar}>
                  <TouchableOpacity style={styles.secondaryAction} onPress={takePhotoForOcr} disabled={busy} activeOpacity={0.8}>
                    {busy ? <ActivityIndicator color="#fff" /> : (
                      <>
                        <Ionicons name="camera-outline" size={18} color="#fff" />
                        <Text style={styles.secondaryActionText}>No barcode? Snap the plate</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
              <TouchableOpacity style={styles.closeBtn} onPress={() => setOpen(false)}>
                <Ionicons name="close" size={26} color="#fff" />
              </TouchableOpacity>
            </>
          ) : (
            <View style={[styles.ocrResults, {backgroundColor: isDark ? theme.surface.base : '#fff'}]}>
              <View style={styles.ocrHeader}>
                <Text style={[styles.ocrTitle, {color: theme.text.title}]}>Tap the serial number</Text>
                <TouchableOpacity onPress={() => { setMode('barcode'); handledRef.current = false; }}>
                  <Ionicons name="camera-reverse-outline" size={24} color={accent} />
                </TouchableOpacity>
              </View>
              {candidates.length > 0 ? (
                candidates.map((c) => (
                  <TouchableOpacity key={c} style={[styles.candidate, {borderColor: isDark ? theme.surface.border : UI.surface.border}]} onPress={() => finish(c)} activeOpacity={0.7}>
                    <Text style={[styles.candidateText, {color: theme.text.title}]}>{c}</Text>
                    <Ionicons name="chevron-forward" size={18} color={theme.text.muted} />
                  </TouchableOpacity>
                ))
              ) : (
                <Text style={[styles.ocrEmpty, {color: theme.text.muted}]}>
                  Couldn&apos;t read any text. Try again with the plate in focus, or close and type the serial manually.
                </Text>
              )}
              <View style={styles.ocrActionsRow}>
                <TouchableOpacity style={[styles.ocrRetry, {borderColor: accent}]} onPress={() => { setMode('barcode'); handledRef.current = false; }} activeOpacity={0.8}>
                  <Text style={[styles.ocrRetryText, {color: accent}]}>Retry</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.ocrClose, {backgroundColor: accent}]} onPress={() => setOpen(false)} activeOpacity={0.85}>
                  <Text style={styles.ocrCloseText}>Type manually</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: {fontSize: 13, fontWeight: '700'},
  modalRoot: {flex: 1, backgroundColor: '#000'},
  overlay: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  reticle: {
    width: 260,
    height: 150,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.9)',
    borderRadius: 16,
    backgroundColor: 'transparent',
  },
  hint: {color: '#fff', marginTop: 20, fontSize: 15, fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4},
  bottomBar: {position: 'absolute', bottom: 60, left: 0, right: 0, alignItems: 'center'},
  secondaryAction: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 18, paddingVertical: 14, borderRadius: 14},
  secondaryActionText: {color: '#fff', fontWeight: '700', fontSize: 15},
  closeBtn: {position: 'absolute', top: 60, right: 20, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center'},
  ocrResults: {flex: 1, paddingTop: 70, paddingHorizontal: 20},
  ocrHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16},
  ocrTitle: {fontSize: 20, fontWeight: '800'},
  candidate: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 16, marginBottom: 10},
  candidateText: {fontSize: 17, fontWeight: '700', letterSpacing: 0.5},
  ocrEmpty: {fontSize: 15, lineHeight: 22, marginTop: 8},
  ocrActionsRow: {flexDirection: 'row', gap: 12, marginTop: 20},
  ocrRetry: {flex: 1, borderWidth: 1.5, borderRadius: 12, paddingVertical: 14, alignItems: 'center'},
  ocrRetryText: {fontWeight: '700', fontSize: 15},
  ocrClose: {flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center'},
  ocrCloseText: {color: '#fff', fontWeight: '700', fontSize: 15},
});
