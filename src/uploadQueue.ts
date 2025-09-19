import BackgroundFetch, {
  BackgroundFetchConfig,
} from 'react-native-background-fetch';
import Upload from 'react-native-background-upload';
import {MMKV} from 'react-native-mmkv';

export type UploadStrategy = 'fetch' | 'backgroundUpload';
export type UploadJobStatus = 'pending' | 'uploading' | 'error' | 'completed';

export interface UploadJob {
  id: string;
  endpoint: string;
  method: 'POST' | 'PUT';
  jsonPayload: string;
  fileUri: string;
  fileName: string;
  mimeType: string;
  createdAt: number;
  attempts: number;
  status: UploadJobStatus;
  strategy: UploadStrategy;
  uploadId?: string;
  progress?: number;
  lastError?: string;
  lastAttemptAt?: number;
}

export interface UploadJobInput {
  endpoint: string;
  method?: 'POST' | 'PUT';
  jsonPayload: string;
  fileUri: string;
  fileName: string;
  mimeType: string;
  strategy?: UploadStrategy;
}

const STORAGE_KEY = 'upload_queue_jobs_v1';
const storage = new MMKV({id: 'upload-queue'});

const listeners = new Set<(jobs: UploadJob[]) => void>();
let currentProcessing: Promise<void> | null = null;
let backgroundListenersAttached = false;

export function subscribe(listener: (jobs: UploadJob[]) => void) {
  listeners.add(listener);
  listener(readJobs());
  return () => listeners.delete(listener);
}

function notify(jobs: UploadJob[]) {
  listeners.forEach(listener => listener(jobs));
}

function readJobs(): UploadJob[] {
  try {
    const raw = storage.getString(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const data = JSON.parse(raw) as UploadJob[];
    if (!Array.isArray(data)) {
      return [];
    }
    return data.map(item => ({
      ...item,
      strategy: item.strategy ?? 'fetch',
      attempts: item.attempts ?? 0,
    }));
  } catch (error) {
    console.warn('[UploadQueue] Failed to parse queue', error);
    return [];
  }
}

function writeJobs(jobs: UploadJob[]) {
  storage.set(STORAGE_KEY, JSON.stringify(jobs));
  notify(jobs);
}

function mutateJobById(
  id: string,
  updater: (job: UploadJob) => void,
): UploadJob | undefined {
  const jobs = readJobs();
  const index = jobs.findIndex(item => item.id === id);
  if (index === -1) {
    return undefined;
  }
  const job = {...jobs[index]};
  updater(job);
  const next = [...jobs];
  next[index] = job;
  writeJobs(next);
  return job;
}

function removeJobById(id: string) {
  const jobs = readJobs();
  const next = jobs.filter(item => item.id !== id);
  if (next.length === jobs.length) {
    return;
  }
  writeJobs(next);
}

function findJobByUploadId(uploadId: string): UploadJob | undefined {
  return readJobs().find(item => item.uploadId === uploadId);
}

function resolveFileUri(uri: string) {
  if (!uri) {
    throw new Error('Invalid file uri');
  }
  if (uri.startsWith('file://')) {
    return decodeURI(uri);
  }
  if (uri.startsWith('/')) {
    return `file://${decodeURI(uri)}`;
  }
  return `file://${decodeURI(uri)}`;
}

function attachBackgroundUploadListeners() {
  if (backgroundListenersAttached) {
    return;
  }
  backgroundListenersAttached = true;

  Upload.addListener('progress', null, ({id, progress}) => {
    const job = findJobByUploadId(id);
    if (!job) {
      return;
    }
    mutateJobById(job.id, existing => {
      existing.progress = progress;
      existing.status = 'uploading';
    });
  });

  Upload.addListener('completed', null, ({id, responseCode}) => {
    const job = findJobByUploadId(id);
    if (!job) {
      return;
    }
    if (responseCode >= 200 && responseCode < 300) {
      removeJobById(job.id);
      return;
    }
    mutateJobById(job.id, existing => {
      existing.status = 'error';
      existing.lastError = `HTTP ${responseCode}`;
      existing.uploadId = undefined;
      existing.progress = undefined;
    });
  });

  Upload.addListener('error', null, ({id, error}) => {
    const job = findJobByUploadId(id);
    if (!job) {
      return;
    }
    mutateJobById(job.id, existing => {
      existing.status = 'error';
      existing.lastError = error;
      existing.uploadId = undefined;
      existing.progress = undefined;
    });
  });

  Upload.addListener('cancelled', null, ({id}) => {
    const job = findJobByUploadId(id);
    if (!job) {
      return;
    }
    mutateJobById(job.id, existing => {
      existing.status = 'error';
      existing.lastError = 'Upload cancelled';
      existing.uploadId = undefined;
      existing.progress = undefined;
    });
  });
}

attachBackgroundUploadListeners();

export function enqueue(jobInput: UploadJobInput): UploadJob {
  const jobs = readJobs();
  const job: UploadJob = {
    id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    endpoint: jobInput.endpoint,
    method: jobInput.method ?? 'POST',
    jsonPayload: jobInput.jsonPayload,
    fileUri: jobInput.fileUri,
    fileName: jobInput.fileName,
    mimeType: jobInput.mimeType,
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
    strategy: jobInput.strategy ?? 'fetch',
  };
  jobs.push(job);
  writeJobs(jobs);
  if (job.strategy === 'backgroundUpload') {
    startBackgroundUpload(job).catch(error => {
      console.warn('[UploadQueue] start background upload failed', error);
    });
  }
  return job;
}

async function startBackgroundUpload(job: UploadJob) {
  if (job.uploadId) {
    return;
  }

  attachBackgroundUploadListeners();
  const latest = readJobs().find(item => item.id === job.id);
  if (latest?.uploadId) {
    return;
  }
  const path = resolveFileUri(job.fileUri);
  await mutateJobById(job.id, existing => {
    existing.status = 'uploading';
    existing.lastAttemptAt = Date.now();
    existing.lastError = undefined;
    existing.attempts += 1;
    existing.progress = 0;
    existing.uploadId = undefined;
  });

  try {
    const uploadId = await Upload.startUpload({
      url: job.endpoint,
      path,
      method: job.method,
      type: 'multipart',
      field: 'media',
      headers: {
        Accept: 'application/json',
      },
      parameters: {
        payload: job.jsonPayload,
        filename: job.fileName,
      },
    });

    mutateJobById(job.id, existing => {
      existing.uploadId = uploadId;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    mutateJobById(job.id, existing => {
      existing.status = 'error';
      existing.lastError = message;
      existing.lastAttemptAt = Date.now();
      existing.progress = undefined;
    });
  }
}

async function performFetchUpload(job: UploadJob) {
  const formData = new FormData();
  formData.append('payload', job.jsonPayload);
  formData.append('media', {
    uri: job.fileUri,
    type: job.mimeType,
    name: job.fileName,
  } as any);

  const response = await fetch(job.endpoint, {
    method: job.method,
    body: formData,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
}

export async function processPendingJobs() {
  if (currentProcessing) {
    return currentProcessing;
  }

  currentProcessing = (async () => {
    const jobs = readJobs();
    if (!jobs.length) {
      return;
    }

    for (const job of jobs) {
      const latest = readJobs().find(item => item.id === job.id);
      if (!latest) {
        continue;
      }
      if (latest.status === 'completed') {
        continue;
      }

      if (latest.strategy === 'backgroundUpload') {
        if (
          latest.status === 'pending' ||
          (latest.status === 'error' && !latest.uploadId)
        ) {
          await startBackgroundUpload(latest);
        }
        continue;
      }

      if (latest.status === 'uploading') {
        continue;
      }

      try {
        await mutateJobById(latest.id, existing => {
          existing.status = 'uploading';
          existing.lastAttemptAt = Date.now();
          existing.attempts += 1;
          existing.lastError = undefined;
        });

        await performFetchUpload(latest);

        removeJobById(latest.id);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        mutateJobById(latest.id, existing => {
          existing.status = 'error';
          existing.lastError = message;
          existing.lastAttemptAt = Date.now();
        });
      }
    }
  })();

  try {
    await currentProcessing;
  } finally {
    currentProcessing = null;
  }
}

export function readQueueSnapshot() {
  return readJobs();
}

export async function initBackgroundFetch(config: BackgroundFetchConfig = {}) {
  const defaultConfig: BackgroundFetchConfig = {
    minimumFetchInterval: 15,
    stopOnTerminate: false,
    enableHeadless: true,
    startOnBoot: true,
    requiredNetworkType: BackgroundFetch.NETWORK_TYPE_ANY,
    forceAlarmManager: false,
  };

  await BackgroundFetch.configure(
    {...defaultConfig, ...config},
    async taskId => {
      console.log('[BackgroundFetch] task: ', taskId);
      try {
        await processPendingJobs();
      } finally {
        BackgroundFetch.finish(taskId);
      }
    },
    error => {
      console.warn('[BackgroundFetch] configure failed', error);
    },
  );

  await BackgroundFetch.start();
}

export function scheduleOneOffFetch(taskId = 'upload-queue-sync') {
  BackgroundFetch.scheduleTask({
    taskId,
    forceAlarmManager: false,
    delay: 5000,
    periodic: true,
    enableHeadless: true,
    stopOnTerminate: false,
    startOnBoot: true,
    requiredNetworkType: BackgroundFetch.NETWORK_TYPE_ANY,
  }).catch(error => {
    console.warn('[BackgroundFetch] schedule task error', error);
  });
}
