import AsyncStorage from '@react-native-async-storage/async-storage';

const JOB_DOCUMENT_LINK_KEY = 'job_document_link_v1';

interface PendingJobDocumentLink {
  jobId: string;
}

export async function setPendingJobDocumentLink(jobId: string) {
  await AsyncStorage.setItem(
    JOB_DOCUMENT_LINK_KEY,
    JSON.stringify({jobId} satisfies PendingJobDocumentLink),
  );
}

export async function getPendingJobDocumentLink(): Promise<PendingJobDocumentLink | null> {
  const raw = await AsyncStorage.getItem(JOB_DOCUMENT_LINK_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as PendingJobDocumentLink;
    return parsed?.jobId ? parsed : null;
  } catch {
    return null;
  }
}

export async function clearPendingJobDocumentLink() {
  await AsyncStorage.removeItem(JOB_DOCUMENT_LINK_KEY);
}

export async function consumePendingJobDocumentLink(): Promise<PendingJobDocumentLink | null> {
  const pending = await getPendingJobDocumentLink();
  await clearPendingJobDocumentLink();
  return pending;
}