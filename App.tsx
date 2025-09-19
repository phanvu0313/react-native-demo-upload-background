import React, {useEffect, useMemo, useState} from 'react';
import {
  Alert,
  FlatList,
  SafeAreaView,
  Text,
  TextInput,
  TouchableOpacity,
  Platform,
  View,
} from 'react-native';
import DocumentPicker from 'react-native-document-picker';
import NetInfo, {NetInfoState} from '@react-native-community/netinfo';
import {
  UploadJob,
  UploadStrategy,
  enqueue,
  initBackgroundFetch,
  processPendingJobs,
  readQueueSnapshot,
  scheduleOneOffFetch,
  subscribe,
} from './src/uploadQueue';
import {UploadNotifications} from './src/notificationManager';

interface LocalFileInfo {
  uri: string;
  name: string;
  type: string;
  size?: number | null;
}

const styles = {
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  content: {
    flex: 1,
    padding: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#d0d0d0',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    backgroundColor: '#fff',
    minHeight: 44,
  },
  textArea: {
    minHeight: 120,
    textAlignVertical: 'top' as const,
  },
  button: {
    backgroundColor: '#0066cc',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginTop: 12,
  },
  buttonText: {
    color: '#fff',
    fontWeight: '600',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  modeSelector: {
    flexDirection: 'row' as const,
    backgroundColor: '#e8f0fe',
    borderRadius: 8,
    padding: 4,
    marginBottom: 20,
  },
  modeOption: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center' as const,
  },
  modeOptionActive: {
    backgroundColor: '#fff',
    shadowColor: '#1a73e8',
    shadowOpacity: 0.2,
    shadowOffset: {width: 0, height: 2},
    shadowRadius: 4,
    elevation: 2,
  },
  modeOptionText: {
    fontWeight: '500',
    color: '#1a73e8',
  },
  modeOptionTextActive: {
    fontWeight: '600',
    color: '#0b57d0',
  },
  uploadBanner: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#202124',
    marginBottom: 16,
  },
  uploadBannerTitle: {
    color: '#fff',
    fontWeight: '600',
    marginBottom: 6,
  },
  uploadBannerMeta: {
    color: '#e8eaed',
    fontSize: 12,
    marginBottom: 8,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#5f6368',
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#8ab4f8',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 24,
    marginBottom: 12,
  },
  jobCard: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#ececec',
  },
  jobStatus: {
    fontWeight: '600',
  },
  networkBadge: (online: boolean) => ({
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    alignSelf: 'flex-start' as const,
    backgroundColor: online ? '#e0fae6' : '#fdecea',
    marginBottom: 16,
  }),
  networkBadgeText: (online: boolean) => ({
    color: online ? '#137333' : '#b3261e',
    fontWeight: '600',
  }),
  fileChip: {
    backgroundColor: '#eef2ff',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    alignSelf: 'flex-start' as const,
  },
  fileChipText: {
    color: '#2c3e50',
    fontWeight: '500',
  },
  noFileText: {
    marginBottom: 8,
    color: '#5f6368',
  },
  divider: {
    height: 1,
    backgroundColor: '#e6e6e6',
    marginVertical: 10,
  },
};

function formatBytes(bytes?: number | null) {
  if (!bytes || bytes <= 0) {
    return '—';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  const base = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  const value = bytes / Math.pow(1024, base);
  return `${value.toFixed(1)} ${units[base]}`;
}

function formatStatus(status: UploadJob['status']) {
  switch (status) {
    case 'pending':
      return 'Đang chờ';
    case 'uploading':
      return 'Đang upload';
    case 'completed':
      return 'Hoàn tất';
    case 'error':
      return 'Lỗi';
    default:
      return status;
  }
}

function formatStrategy(strategy: UploadStrategy) {
  switch (strategy) {
    case 'backgroundUpload':
      return 'Background Upload';
    case 'fetch':
    default:
      return 'Fetch + BackgroundFetch';
  }
}

function formatTime(timestamp?: number) {
  if (!timestamp) {
    return '—';
  }
  const date = new Date(timestamp);
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
}

const defaultPayload = JSON.stringify(
  {
    userId: '123',
    note: 'Upload thử nghiệm',
  },
  null,
  2,
);

export default function App() {
  const [endpoint, setEndpoint] = useState('https://httpbin.org/post');
  const [payload, setPayload] = useState(defaultPayload);
  const [selectedFile, setSelectedFile] = useState<LocalFileInfo | undefined>();
  const [queue, setQueue] = useState<UploadJob[]>(() => readQueueSnapshot());
  const [netInfo, setNetInfo] = useState<NetInfoState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadMode, setUploadMode] = useState<UploadStrategy>('fetch');

  const uploadingJobs = useMemo(
    () => queue.filter(job => job.status === 'uploading'),
    [queue],
  );

  const waitingJobsCount = useMemo(
    () =>
      queue.filter(
        job =>
          job.status === 'pending' || (job.status === 'error' && !job.uploadId),
      ).length,
    [queue],
  );

  const averageProgress = useMemo(() => {
    if (!uploadingJobs.length) {
      return 0;
    }
    const total = uploadingJobs.reduce((sum, job) => {
      const value = job.progress ?? 0;
      if (value < 0) {
        return sum;
      }
      return sum + value;
    }, 0);
    return Math.min(100, Math.max(0, total / uploadingJobs.length));
  }, [uploadingJobs]);

  useEffect(() => {
    const unsubscribe = subscribe(setQueue);
    return unsubscribe;
  }, []);

  useEffect(() => {
    initBackgroundFetch().catch(error => {
      console.warn('[BackgroundFetch] init error', error);
    });
    scheduleOneOffFetch();
    processPendingJobs().catch(error => {
      console.warn('[UploadQueue] initial sync error', error);
    });
    if (Platform.OS === 'ios') {
      UploadNotifications.requestPermissions().catch(error => {
        console.warn('[UploadNotifications] request permission error', error);
      });
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'ios') {
      return;
    }
    if (uploadingJobs.length > 0) {
      UploadNotifications.showOrUpdateProgress(
        Math.round(averageProgress),
        uploadingJobs.length,
        waitingJobsCount,
      );
    } else {
      UploadNotifications.clearProgressNotification();
    }
  }, [averageProgress, uploadingJobs.length, waitingJobsCount]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setNetInfo(state);
      if (state.isConnected && state.isInternetReachable !== false) {
        processPendingJobs().catch(error => {
          console.warn('[UploadQueue] process error', error);
        });
      }
    });
    return () => unsubscribe();
  }, []);

  const isOnline = useMemo(() => {
    if (!netInfo) {
      return false;
    }
    if (netInfo.isInternetReachable === null) {
      return !!netInfo.isConnected;
    }
    return !!netInfo.isConnected && !!netInfo.isInternetReachable;
  }, [netInfo]);

  const handlePickFile = async () => {
    try {
      const document = await DocumentPicker.pickSingle({
        copyTo: 'documentDirectory',
        presentationStyle: 'formSheet',
        type: [DocumentPicker.types.allFiles],
      });
      const uri = document.fileCopyUri ?? document.uri;
      if (!uri) {
        throw new Error('Không thể lấy được đường dẫn file.');
      }
      setSelectedFile({
        uri,
        name: document.name ?? `upload-${Date.now()}`,
        type: document.type ?? 'application/octet-stream',
        size: document.size,
      });
    } catch (error) {
      if (DocumentPicker.isCancel(error)) {
        return;
      }
      const message = error instanceof Error ? error.message : 'Không xác định';
      Alert.alert('Chọn file thất bại', message);
    }
  };

  const handleSubmit = async () => {
    if (!endpoint.trim()) {
      Alert.alert('Thiếu endpoint', 'Vui lòng nhập URL server để upload.');
      return;
    }
    if (!selectedFile) {
      Alert.alert('Thiếu file', 'Vui lòng chọn file media trước khi upload.');
      return;
    }

    let jsonString = payload;
    try {
      const parsed = JSON.parse(payload);
      jsonString = JSON.stringify(parsed);
    } catch (error) {
      Alert.alert('Payload không hợp lệ', 'Vui lòng nhập JSON hợp lệ.');
      return;
    }

    setIsSubmitting(true);
    try {
      enqueue({
        endpoint: endpoint.trim(),
        jsonPayload: jsonString,
        fileUri: selectedFile.uri,
        fileName: selectedFile.name,
        mimeType: selectedFile.type,
        strategy: uploadMode,
      });

      const state = await NetInfo.fetch();
      if (state.isConnected && state.isInternetReachable !== false) {
        await processPendingJobs();
      }

      Alert.alert(
        'Đã thêm vào hàng chờ',
        isOnline
          ? 'Bắt đầu upload ngay khi có thể.'
          : 'Sẽ tự động upload khi có mạng.',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không xác định';
      Alert.alert('Không thể thêm vào hàng chờ', message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderJob = ({item}: {item: UploadJob}) => (
    <View style={styles.jobCard}>
      <Text style={styles.jobStatus}>{formatStatus(item.status)}</Text>
      <View style={styles.divider} />
      <Text>Endpoint: {item.endpoint}</Text>
      <Text>File: {item.fileName}</Text>
      <Text>Kiểu: {formatStrategy(item.strategy)}</Text>
      <Text>Thử: {item.attempts}</Text>
      <Text>Khởi tạo: {formatTime(item.createdAt)}</Text>
      <Text>Lần thử gần nhất: {formatTime(item.lastAttemptAt)}</Text>
      {item.strategy === 'backgroundUpload' && item.progress !== undefined ? (
        <Text>Tiến độ: {Math.round(item.progress)}%</Text>
      ) : null}
      {item.lastError ? <Text>Lỗi: {item.lastError}</Text> : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.title}>Background Upload Demo</Text>
        {uploadingJobs.length > 0 ? (
          <View style={styles.uploadBanner}>
            <Text style={styles.uploadBannerTitle}>
              Đang upload {uploadingJobs.length} mục
            </Text>
            <Text style={styles.uploadBannerMeta}>
              Tiến độ trung bình {Math.round(averageProgress)}%
              {waitingJobsCount > 0
                ? ` · ${waitingJobsCount} mục đang chờ`
                : ''}
            </Text>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {width: `${Math.round(averageProgress)}%`},
                ]}
              />
            </View>
          </View>
        ) : null}
        <View style={styles.modeSelector}>
          {(['fetch', 'backgroundUpload'] as UploadStrategy[]).map(mode => {
            const active = uploadMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                style={[
                  styles.modeOption,
                  active ? styles.modeOptionActive : null,
                ]}
                onPress={() => setUploadMode(mode)}>
                <Text
                  style={[
                    styles.modeOptionText,
                    active ? styles.modeOptionTextActive : null,
                  ]}>
                  {mode === 'fetch'
                    ? 'Fetch + BackgroundFetch'
                    : 'Background Upload'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.networkBadge(isOnline)}>
          <Text style={styles.networkBadgeText(isOnline)}>
            {isOnline ? 'Đang trực tuyến' : 'Ngoại tuyến'}
          </Text>
        </View>

        <Text style={styles.label}>Endpoint</Text>
        <TextInput
          placeholder="https://..."
          value={endpoint}
          onChangeText={setEndpoint}
          autoCapitalize="none"
          style={styles.input}
        />

        <Text style={styles.label}>Payload JSON</Text>
        <TextInput
          multiline
          value={payload}
          onChangeText={setPayload}
          style={[styles.input, styles.textArea]}
          autoCorrect={false}
          autoCapitalize="none"
        />

        <Text style={styles.label}>Media</Text>
        {selectedFile ? (
          <View style={styles.fileChip}>
            <Text style={styles.fileChipText}>
              {selectedFile.name} · {formatBytes(selectedFile.size ?? null)}
            </Text>
          </View>
        ) : (
          <Text style={styles.noFileText}>Chưa chọn file</Text>
        )}

        <TouchableOpacity style={styles.button} onPress={handlePickFile}>
          <Text style={styles.buttonText}>Chọn file</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, isSubmitting ? styles.buttonDisabled : null]}
          onPress={handleSubmit}
          disabled={isSubmitting}>
          <Text style={styles.buttonText}>
            {isSubmitting ? 'Đang xử lý…' : 'Gửi lên hàng chờ'}
          </Text>
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Danh sách hàng chờ</Text>
        <FlatList
          data={queue}
          keyExtractor={item => item.id}
          renderItem={renderJob}
          ListEmptyComponent={<Text>Không có yêu cầu nào.</Text>}
        />
      </View>
    </SafeAreaView>
  );
}
