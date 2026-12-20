import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { DriverRequestItem } from '../protocol/types';
import { ThemePalette } from '../theme/colors';

const ISSUE_CATEGORIES = [
  'Battery Issue',
  'Brake / Tyre',
  'Motor / Power',
  'Charger Issue',
  'Body / Noise',
  'Other',
] as const;

const MAX_VOICE_SECONDS = 60;

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatYmd(ymd?: string): string {
  if (!ymd) return '—';
  const parts = ymd.slice(0, 10).split('-');
  if (parts.length !== 3) return ymd;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dt.getTime())) return ymd;
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function getStatusBadgeStyle(st: DriverRequestItem['status'], isDark: boolean) {
  if (st === 'Approved' || st === 'Completed') {
    return {
      bg: isDark ? '#14331D' : '#DCFCE7',
      text: isDark ? '#4ADE80' : '#15803D',
    };
  }
  if (st === 'Scheduled') {
    return {
      bg: isDark ? '#172554' : '#DBEAFE',
      text: isDark ? '#93C5FD' : '#1D4ED8',
    };
  }
  if (st === 'In Progress') {
    return {
      bg: isDark ? '#1E293B' : '#E0F2FE',
      text: isDark ? '#7DD3FC' : '#0369A1',
    };
  }
  if (st === 'Rejected') {
    return {
      bg: isDark ? '#3B1219' : '#FEE2E2',
      text: isDark ? '#FCA5A5' : '#DC2626',
    };
  }
  return {
    bg: isDark ? '#382B0C' : '#FEF3C7',
    text: isDark ? '#FBBF24' : '#B45309',
  };
}

const WebAudioPlayer: React.FC<{ src: string }> = ({ src }) => {
  if (Platform.OS !== 'web') return null;
  return React.createElement('audio', {
    src,
    controls: true,
    playsInline: true,
    preload: 'auto',
    style: { width: '100%', height: 38, marginTop: 4, display: 'block' },
  });
};

interface IssueTicketsListPageProps {
  items: DriverRequestItem[];
  loading: boolean;
  theme: ThemePalette;
  isDark: boolean;
  onBack: () => void;
  onNewIssue: () => void;
}

export const IssueTicketsListPage: React.FC<IssueTicketsListPageProps> = ({
  items,
  loading,
  theme,
  isDark,
  onBack,
  onNewIssue,
}) => {
  const styles = useMemo(() => createStyles(theme, isDark), [theme, isDark]);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  return (
    <View style={styles.screen}>
      <View style={styles.subHeaderBar}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack} activeOpacity={0.8}>
          <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.subHeaderTitle}>Issue Tickets</Text>
        <TouchableOpacity
          style={styles.headerCtaBtn}
          onPress={onNewIssue}
          activeOpacity={0.85}
        >
          <Ionicons name="add" size={16} color="#111827" />
          <Text style={styles.headerCtaText}>New</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.listHeaderRow}>
          <Text style={styles.listHeading}>Your Issue Tickets</Text>
          {loading ? (
            <ActivityIndicator size="small" color="#84CC16" />
          ) : (
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>{items.length} total</Text>
            </View>
          )}
        </View>

        {items.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.emptyText}>
              No issue tickets submitted yet. Tap &quot;+ New&quot; above to attach a photo, describe the problem, or record a voice note.
            </Text>
          </View>
        ) : (
          items.map((item) => {
            const badge = getStatusBadgeStyle(item.status, isDark);
            const hasSchedule = Boolean(
              item.scheduledDate || item.scheduledTime || item.assignedAgentName
            );

            return (
              <View key={item.id} style={styles.ticketCard}>
                <View style={styles.ticketTopRow}>
                  <View style={styles.ticketTypeRow}>
                    <Ionicons
                      name="warning-outline"
                      size={14}
                      color={theme.textSecondary}
                    />
                    <Text style={styles.ticketTypeTag}>Issue Ticket</Text>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.statusPillText, { color: badge.text }]}>
                      {item.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Text style={styles.ticketTitle}>{item.title}</Text>

                {item.details ? (
                  <Text style={styles.ticketDetails}>{item.details}</Text>
                ) : null}

                {item.issuePhotoUrl ? (
                  <TouchableOpacity
                    activeOpacity={0.9}
                    onPress={() => setPreviewPhoto(item.issuePhotoUrl || null)}
                  >
                    <Image
                      source={{ uri: item.issuePhotoUrl }}
                      style={styles.ticketPhoto}
                      resizeMode="cover"
                    />
                  </TouchableOpacity>
                ) : null}

                {item.voiceNoteUrl ? (
                  <View style={styles.voiceCard}>
                    <View style={styles.voiceHeader}>
                      <Ionicons name="mic" size={14} color={isDark ? '#C8F23A' : '#3F6212'} />
                      <Text style={styles.voiceLabel}>
                        Voice Note
                        {item.voiceDurationSec
                          ? ` • ${formatDuration(item.voiceDurationSec)}`
                          : ''}
                      </Text>
                    </View>
                    {Platform.OS === 'web' ? (
                      <WebAudioPlayer src={item.voiceNoteUrl} />
                    ) : (
                      <Text style={styles.nativeVoiceHint}>
                        Audio attached (playable in Slick Admin / web)
                      </Text>
                    )}
                  </View>
                ) : null}

                {hasSchedule ? (
                  <View style={styles.scheduleBox}>
                    <View style={styles.scheduleHeader}>
                      <Ionicons name="calendar" size={15} color="#15803D" />
                      <Text style={styles.scheduleHeading}>
                        Service Scheduled
                      </Text>
                    </View>
                    {item.scheduledDate || item.scheduledTime ? (
                      <Text style={styles.scheduleText}>
                        Visit: {formatYmd(item.scheduledDate)}
                        {item.scheduledTime ? ` • ${item.scheduledTime}` : ''}
                      </Text>
                    ) : null}
                    {item.assignedAgentName ? (
                      <View style={styles.agentRow}>
                        <Text style={styles.scheduleText}>
                          Agent: {item.assignedAgentName}
                          {item.assignedAgentPhone
                            ? ` (${item.assignedAgentPhone})`
                            : ''}
                        </Text>
                        {item.assignedAgentPhone ? (
                          <TouchableOpacity
                            style={styles.callAgentBtn}
                            onPress={() =>
                              void Linking.openURL(
                                `tel:${item.assignedAgentPhone}`
                              ).catch(() => undefined)
                            }
                          >
                            <Ionicons name="call" size={12} color="#111827" />
                            <Text style={styles.callAgentText}>Call</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {item.adminNote ? (
                  <View style={styles.adminNoteBox}>
                    <Text style={styles.adminNoteLabel}>Admin Note</Text>
                    <Text style={styles.adminNoteText}>{item.adminNote}</Text>
                  </View>
                ) : null}

                <Text style={styles.timestamp}>
                  Submitted on {formatShortDate(item.createdAt)}
                </Text>
              </View>
            );
          })
        )}
      </ScrollView>

      <Modal
        visible={Boolean(previewPhoto)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewPhoto(null)}
      >
        <View style={styles.photoModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPreviewPhoto(null)}
          />
          <View style={styles.photoModalInner}>
            <TouchableOpacity
              style={styles.photoModalClose}
              onPress={() => setPreviewPhoto(null)}
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
            {previewPhoto ? (
              <Image
                source={{ uri: previewPhoto }}
                style={styles.photoModalImg}
                resizeMode="contain"
              />
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
};

interface IssueTicketFormPageProps {
  theme: ThemePalette;
  isDark: boolean;
  submitting: boolean;
  onBack: () => void;
  onSubmit: (data: {
    title: string;
    details?: string;
    issuePhotoUrl?: string;
    voiceNoteUrl?: string;
    voiceDurationSec?: number;
  }) => Promise<void>;
}

export const IssueTicketFormPage: React.FC<IssueTicketFormPageProps> = ({
  theme,
  isDark,
  submitting,
  onBack,
  onSubmit,
}) => {
  const styles = useMemo(() => createStyles(theme, isDark), [theme, isDark]);
  const [category, setCategory] = useState<string>('Battery Issue');
  const [details, setDetails] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [voiceDataUrl, setVoiceDataUrl] = useState<string | null>(null);
  const [voiceDurationSec, setVoiceDurationSec] = useState<number>(0);
  const [isRecording, setIsRecording] = useState(false);
  const [processingVoice, setProcessingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [recordSec, setRecordSec] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordSecRef = useRef(0);

  const stopRecordingCleanup = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      stopRecordingCleanup();
    };
  }, []);

  const pickImage = async (source: 'camera' | 'gallery') => {
    setError(null);
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setError('Camera permission is required to take a photo.');
          return;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setError('Gallery permission is required to pick a photo.');
          return;
        }
      }
      const res =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              allowsEditing: false,
              quality: 0.45,
              base64: true,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsEditing: false,
              quality: 0.45,
              base64: true,
            });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        if (asset.base64) {
          const mime = asset.mimeType || 'image/jpeg';
          setPhotoDataUrl(`data:${mime};base64,${asset.base64}`);
        } else if (asset.uri) {
          setPhotoDataUrl(asset.uri);
        }
      }
    } catch {
      setError('Unable to open camera or gallery. Please try again.');
    }
  };

  const startVoiceRecording = async () => {
    setError(null);
    setVoiceError(null);
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      setVoiceError('Voice recording is supported in the web browser right now.');
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setVoiceError(
        'Microphone API unavailable. Open http://localhost:8081 (or HTTPS) and allow mic permission.'
      );
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setVoiceError('This browser does not support voice recording (MediaRecorder).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const safeSupported = (t: string) => {
        try {
          return typeof MediaRecorder.isTypeSupported === 'function'
            ? MediaRecorder.isTypeSupported(t)
            : false;
        } catch {
          return false;
        }
      };

      // Prefer audio/mp4 on Safari (so playback works in Safari & Chrome); fallback to webm/ogg
      const isSafari =
        /^((?!chrome|android).)*safari/i.test(navigator.userAgent || '');
      const candidates = isSafari
        ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
        : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const preferredType = candidates.find(safeSupported) || '';

      let recorder: MediaRecorder;
      try {
        recorder = preferredType
          ? new MediaRecorder(stream, { mimeType: preferredType })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }
      recorderRef.current = recorder;

      recorder.ondataavailable = (evt: BlobEvent) => {
        if (evt.data && evt.data.size > 0) {
          chunksRef.current.push(evt.data);
        }
      };

      recorder.onerror = () => {
        stopRecordingCleanup();
        setIsRecording(false);
        setProcessingVoice(false);
        setVoiceError('Recording error occurred. Please try again.');
      };

      recorder.onstop = () => {
        stopRecordingCleanup();
        setIsRecording(false);
        const rawType = (recorder.mimeType || preferredType || '').toLowerCase();
        // Normalize mime type (strip ;codecs=... and map mp4/m4a cleanly so <audio> plays everywhere)
        const cleanMime = rawType.includes('mp4') || rawType.includes('aac') || rawType.includes('m4a')
          ? 'audio/mp4'
          : rawType.includes('ogg')
            ? 'audio/ogg'
            : 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        if (!blob.size) {
          setVoiceError('No audio was captured. Speak closer to the mic and try again.');
          return;
        }
        const finalSec = Math.max(1, recordSecRef.current);
        setVoiceDurationSec(finalSec);
        setProcessingVoice(true);
        const reader = new FileReader();
        reader.onloadend = () => {
          setProcessingVoice(false);
          if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
            const commaIdx = reader.result.indexOf(',');
            if (commaIdx > 0) {
              setVoiceDataUrl(`data:${cleanMime};base64,${reader.result.slice(commaIdx + 1)}`);
            } else {
              setVoiceDataUrl(reader.result);
            }
          } else {
            setVoiceError('Could not process recorded audio. Please try again.');
          }
        };
        reader.onerror = () => {
          setProcessingVoice(false);
          setVoiceError('Failed to read recorded audio. Please try again.');
        };
        reader.readAsDataURL(blob);
      };

      recordSecRef.current = 0;
      setRecordSec(0);
      setVoiceDataUrl(null);
      setIsRecording(true);
      // Use timeslice (250ms) so Safari & Chrome reliably flush chunks before stop()
      recorder.start(250);

      timerRef.current = setInterval(() => {
        recordSecRef.current += 1;
        setRecordSec(recordSecRef.current);
        if (recordSecRef.current >= MAX_VOICE_SECONDS) {
          if (recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
        }
      }, 1000);
    } catch (err) {
      stopRecordingCleanup();
      setIsRecording(false);
      setProcessingVoice(false);
      const msg =
        err instanceof Error && err.message
          ? `Microphone error: ${err.message}`
          : 'Microphone access denied. Allow mic permission in browser settings and try again.';
      setVoiceError(msg);
    }
  };

  const stopVoiceRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleSubmitPress = async () => {
    const trimmed = details.trim();
    if (!trimmed && !photoDataUrl && !voiceDataUrl) {
      setError('Please describe the problem, take a photo, or record a voice note.');
      return;
    }
    setError(null);
    await onSubmit({
      title: category,
      details: trimmed || undefined,
      issuePhotoUrl: photoDataUrl || undefined,
      voiceNoteUrl: voiceDataUrl || undefined,
      voiceDurationSec: voiceDataUrl ? voiceDurationSec : undefined,
    });
  };

  return (
    <View style={styles.screen}>
      <View style={styles.subHeaderBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => {
            if (isRecording) stopVoiceRecording();
            onBack();
          }}
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color={theme.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.subHeaderTitle}>Report an Issue</Text>
        <View style={styles.backBtnSpacer} />
      </View>

      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Category */}
        <View style={styles.card}>
          <Text style={styles.formSectionTitle}>Issue Category</Text>
          <View style={styles.chipsGrid}>
            {ISSUE_CATEGORIES.map((opt) => {
              const active = category === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  style={[styles.optionChip, active && styles.optionChipActive]}
                  onPress={() => {
                    setCategory(opt);
                    if (error) setError(null);
                  }}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.optionChipText,
                      active && styles.optionChipTextActive,
                    ]}
                  >
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.inputLabel}>Describe the Problem</Text>
          <TextInput
            style={styles.textArea}
            value={details}
            onChangeText={(txt) => {
              setDetails(txt);
              if (error) setError(null);
            }}
            placeholder="Type what happened or what needs checking..."
            placeholderTextColor={theme.textMuted}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />
        </View>

        {/* 2. Photo */}
        <View style={styles.card}>
          <Text style={styles.formSectionTitle}>Attach Photo</Text>
          <Text style={styles.formSectionSub}>
            Take a clear photo of the issue or upload from gallery.
          </Text>

          {photoDataUrl ? (
            <View style={styles.photoPreviewWrap}>
              <Image
                source={{ uri: photoDataUrl }}
                style={styles.photoPreview}
                resizeMode="cover"
              />
              <TouchableOpacity
                style={styles.removeBadge}
                onPress={() => setPhotoDataUrl(null)}
              >
                <Ionicons name="close" size={16} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.mediaBtnRow}>
            <TouchableOpacity
              style={styles.mediaBtn}
              onPress={() => void pickImage('camera')}
              activeOpacity={0.85}
            >
              <Ionicons name="camera-outline" size={18} color={theme.textPrimary} />
              <Text style={styles.mediaBtnText}>
                {photoDataUrl ? 'Retake Photo' : 'Take Photo'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.mediaBtn}
              onPress={() => void pickImage('gallery')}
              activeOpacity={0.85}
            >
              <Ionicons name="images-outline" size={18} color={theme.textPrimary} />
              <Text style={styles.mediaBtnText}>Gallery</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 3. Voice Recording */}
        <View style={styles.card}>
          <Text style={styles.formSectionTitle}>Record Voice Note</Text>
          <Text style={styles.formSectionSub}>
            Explain the issue by voice (up to 60 seconds).
          </Text>

          {Platform.OS !== 'web' ? (
            <Text style={styles.nativeVoiceHint}>
              Voice recording is currently available in the web app. You can still attach a photo and type your issue here.
            </Text>
          ) : isRecording ? (
            <TouchableOpacity
              style={styles.stopRecordBtn}
              onPress={stopVoiceRecording}
              activeOpacity={0.85}
            >
              <View style={styles.recordingDot} />
              <Text style={styles.stopRecordText}>
                Stop Recording • {formatDuration(recordSec)}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.recordBtn}
              onPress={() => void startVoiceRecording()}
              activeOpacity={0.85}
            >
              <Ionicons name="mic-outline" size={18} color="#111827" />
              <Text style={styles.recordBtnText}>
                {voiceDataUrl ? 'Re-record Voice Note' : 'Start Recording'}
              </Text>
            </TouchableOpacity>
          )}

          {processingVoice ? (
            <View style={styles.voiceCard}>
              <View style={styles.voiceHeader}>
                <ActivityIndicator size="small" color="#84CC16" />
                <Text style={styles.voiceLabel}>Processing recording...</Text>
              </View>
            </View>
          ) : null}

          {voiceError ? (
            <Text style={styles.formError}>{voiceError}</Text>
          ) : null}

          {voiceDataUrl && !isRecording && !processingVoice ? (
            <View style={styles.voiceCard}>
              <View style={styles.voiceHeader}>
                <Ionicons name="mic" size={14} color={isDark ? '#C8F23A' : '#3F6212'} />
                <Text style={styles.voiceLabel}>
                  Recorded • {formatDuration(voiceDurationSec)}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setVoiceDataUrl(null);
                    setVoiceDurationSec(0);
                    setVoiceError(null);
                  }}
                  style={{ marginLeft: 'auto' }}
                >
                  <Ionicons name="trash-outline" size={15} color="#DC2626" />
                </TouchableOpacity>
              </View>
              <WebAudioPlayer src={voiceDataUrl} />
            </View>
          ) : null}
        </View>

        {error ? <Text style={styles.formError}>{error}</Text> : null}

        <TouchableOpacity
          style={styles.submitCta}
          disabled={submitting || isRecording || processingVoice}
          onPress={() => void handleSubmitPress()}
          activeOpacity={0.85}
        >
          <Ionicons name="checkmark-circle" size={18} color="#111827" />
          <Text style={styles.submitCtaText}>
            {submitting ? 'Submitting...' : 'Submit Issue Ticket'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

function createStyles(theme: ThemePalette, isDark: boolean) {
  const cardBg = isDark ? '#14181D' : '#FFFFFF';
  const tileBg = isDark ? '#1E242B' : '#F1F5F9';

  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: isDark ? '#0B0E11' : '#F4F6F8',
    },
    content: {
      padding: 16,
      gap: 12,
      paddingBottom: 36,
    },
    subHeaderBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 12,
      backgroundColor: cardBg,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    backBtn: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backBtnSpacer: {
      width: 36,
    },
    subHeaderTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
    },
    headerCtaBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#C8F23A',
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 10,
    },
    headerCtaText: {
      color: '#111827',
      fontSize: 12,
      fontWeight: '800',
    },
    submitCta: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: '#C8F23A',
      borderRadius: 16,
      paddingVertical: 14,
    },
    submitCtaText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '800',
    },
    listHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 4,
    },
    listHeading: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    countPill: {
      backgroundColor: tileBg,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    countPillText: {
      color: theme.textSecondary,
      fontSize: 11.5,
      fontWeight: '700',
    },
    card: {
      backgroundColor: cardBg,
      borderRadius: 18,
      padding: 15,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 10,
    },
    emptyText: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
    ticketCard: {
      backgroundColor: cardBg,
      borderRadius: 18,
      padding: 15,
      borderWidth: 1,
      borderColor: theme.border,
      gap: 8,
    },
    ticketTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    ticketTypeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    ticketTypeTag: {
      color: theme.textSecondary,
      fontSize: 11.5,
      fontWeight: '700',
    },
    statusPill: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
    },
    statusPillText: {
      fontSize: 10.5,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
    ticketTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    ticketDetails: {
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
    ticketPhoto: {
      width: '100%',
      height: 170,
      borderRadius: 12,
      backgroundColor: tileBg,
    },
    voiceCard: {
      backgroundColor: tileBg,
      borderRadius: 12,
      padding: 10,
      gap: 6,
    },
    voiceHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    voiceLabel: {
      color: theme.textPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    nativeVoiceHint: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    scheduleBox: {
      backgroundColor: isDark ? '#14331D' : '#ECFDF5',
      borderWidth: 1,
      borderColor: isDark ? '#166534' : '#86EFAC',
      borderRadius: 12,
      padding: 11,
      gap: 4,
    },
    scheduleHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    scheduleHeading: {
      color: isDark ? '#4ADE80' : '#15803D',
      fontSize: 12.5,
      fontWeight: '800',
    },
    scheduleText: {
      color: isDark ? '#DCFCE7' : '#14532D',
      fontSize: 12.5,
      fontWeight: '700',
    },
    agentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginTop: 2,
    },
    callAgentBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: '#C8F23A',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
    },
    callAgentText: {
      color: '#111827',
      fontSize: 11,
      fontWeight: '800',
    },
    adminNoteBox: {
      backgroundColor: tileBg,
      borderRadius: 10,
      padding: 9,
      gap: 2,
    },
    adminNoteLabel: {
      color: theme.textMuted,
      fontSize: 10.5,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    adminNoteText: {
      color: theme.textPrimary,
      fontSize: 12.5,
      fontWeight: '600',
    },
    timestamp: {
      color: theme.textMuted,
      fontSize: 11.5,
      fontWeight: '600',
    },
    formSectionTitle: {
      color: theme.textPrimary,
      fontSize: 14.5,
      fontWeight: '800',
    },
    formSectionSub: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    chipsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    optionChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: tileBg,
    },
    optionChipActive: {
      backgroundColor: '#C8F23A',
      borderColor: '#C8F23A',
    },
    optionChipText: {
      color: theme.textPrimary,
      fontSize: 12.5,
      fontWeight: '700',
    },
    optionChipTextActive: {
      color: '#111827',
    },
    inputLabel: {
      color: theme.textPrimary,
      fontSize: 12.5,
      fontWeight: '700',
      marginTop: 4,
    },
    textArea: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      backgroundColor: tileBg,
      color: theme.textPrimary,
      fontSize: 13.5,
      padding: 12,
      minHeight: 100,
    },
    photoPreviewWrap: {
      position: 'relative',
    },
    photoPreview: {
      width: '100%',
      height: 180,
      borderRadius: 12,
      backgroundColor: tileBg,
    },
    removeBadge: {
      position: 'absolute',
      top: 8,
      right: 8,
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: 'rgba(15, 23, 42, 0.8)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    mediaBtnRow: {
      flexDirection: 'row',
      gap: 10,
    },
    mediaBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: tileBg,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingVertical: 11,
    },
    mediaBtnText: {
      color: theme.textPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    recordBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: '#C8F23A',
      borderRadius: 12,
      paddingVertical: 12,
    },
    recordBtnText: {
      color: '#111827',
      fontSize: 13,
      fontWeight: '800',
    },
    stopRecordBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: '#DC2626',
      borderRadius: 12,
      paddingVertical: 12,
    },
    recordingDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: '#FFFFFF',
    },
    stopRecordText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
    },
    formError: {
      color: '#DC2626',
      fontSize: 12.5,
      fontWeight: '700',
    },
    photoModalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.88)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 16,
    },
    photoModalInner: {
      width: '100%',
      maxWidth: 640,
      height: '80%',
      justifyContent: 'center',
    },
    photoModalClose: {
      alignSelf: 'flex-end',
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: 'rgba(255,255,255,0.18)',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 8,
    },
    photoModalImg: {
      width: '100%',
      flex: 1,
      borderRadius: 12,
    },
  });
}
