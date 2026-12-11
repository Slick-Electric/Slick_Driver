import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SyncedAssetMedia } from '../protocol/types';
import { ThemePalette } from '../theme/colors';

interface AssetMediaGalleryProps {
  media?: SyncedAssetMedia[];
  fallbackPhotoUrl?: string;
  theme: ThemePalette;
  isDark: boolean;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  emptyLabel?: string;
}

const SLOT_LABELS: Record<string, string> = {
  front: 'Front View',
  rear: 'Rear View',
  left: 'Left Side',
  right: 'Right Side',
  odometer: 'Odometer',
  photo_360: '360° Photo',
  video_360: '360° Video',
  damage: 'Damage Photo',
  extra_video: 'Vehicle Video',
};

function formatSlotLabel(slot: string, mediaType: SyncedAssetMedia['mediaType']): string {
  if (SLOT_LABELS[slot]) return SLOT_LABELS[slot];
  if (!slot) return mediaType === 'video' ? 'Video' : 'Photo';
  return slot
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const AssetMediaGallery: React.FC<AssetMediaGalleryProps> = ({
  media,
  fallbackPhotoUrl,
  theme,
  isDark,
  onRefresh,
  isRefreshing = false,
  emptyLabel = 'No photos or videos uploaded in Slick Admin yet.',
}) => {
  const items = useMemo<SyncedAssetMedia[]>(() => {
    const list = (media || []).filter(
      (m) => m && m.url && (m.mediaType === 'image' || m.mediaType === 'video')
    );
    if (list.length > 0) return list;
    if (fallbackPhotoUrl) {
      return [
        {
          id: 'fallback-photo',
          slot: 'front',
          mediaType: 'image',
          url: fallbackPhotoUrl,
        },
      ];
    }
    return [];
  }, [media, fallbackPhotoUrl]);

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    if (selectedIndex >= items.length) {
      setSelectedIndex(0);
    }
  }, [items.length, selectedIndex]);

  const styles = useMemo(() => createStyles(theme, isDark), [theme, isDark]);
  const photoCount = items.filter((m) => m.mediaType === 'image').length;
  const videoCount = items.filter((m) => m.mediaType === 'video').length;
  const activeItem = items[selectedIndex] || items[0];

  const openVideoExternal = (url: string) => {
    void Linking.openURL(url).catch(() => {});
  };

  if (items.length === 0) {
    return (
      <View style={styles.emptyCard}>
        <View style={styles.emptyIconCircle}>
          <Ionicons name="images-outline" size={22} color={theme.textSecondary} />
        </View>
        <View style={styles.emptyCopy}>
          <Text style={styles.emptyTitle}>Photos &amp; Videos</Text>
          <Text style={styles.emptySub}>{emptyLabel}</Text>
        </View>
        {onRefresh ? (
          <TouchableOpacity
            style={styles.syncMiniBtn}
            onPress={onRefresh}
            disabled={isRefreshing}
            activeOpacity={0.8}
          >
            {isRefreshing ? (
              <ActivityIndicator size="small" color={theme.textPrimary} />
            ) : (
              <>
                <Ionicons name="refresh-outline" size={14} color={theme.textPrimary} />
                <Text style={styles.syncMiniText}>Sync</Text>
              </>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  const countParts: string[] = [];
  if (photoCount > 0) countParts.push(`${photoCount} Photo${photoCount === 1 ? '' : 's'}`);
  if (videoCount > 0) countParts.push(`${videoCount} Video${videoCount === 1 ? '' : 's'}`);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Ionicons name="images-outline" size={16} color={theme.textPrimary} />
          <Text style={styles.headerTitle}>Photos &amp; Videos</Text>
        </View>
        <View style={styles.headerRight}>
          <Text style={styles.countSummary}>{countParts.join(' · ')}</Text>
          {onRefresh ? (
            <TouchableOpacity
              style={styles.refreshIconBtn}
              onPress={onRefresh}
              disabled={isRefreshing}
              activeOpacity={0.75}
              accessibilityLabel="Sync media from Slick Admin"
            >
              {isRefreshing ? (
                <ActivityIndicator size="small" color={theme.textPrimary} />
              ) : (
                <Ionicons name="refresh-outline" size={15} color={theme.textPrimary} />
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Main Stage */}
      <View style={styles.stageWrap}>
        {activeItem.mediaType === 'video' ? (
          Platform.OS === 'web' ? (
            <View style={styles.webVideoWrap}>
              {React.createElement('video', {
                key: activeItem.url,
                src: activeItem.url,
                controls: true,
                playsInline: true,
                preload: 'metadata',
                style: {
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  backgroundColor: '#0B0C0E',
                  borderRadius: 16,
                },
              })}
            </View>
          ) : (
            <TouchableOpacity
              style={styles.nativeVideoPoster}
              onPress={() => openVideoExternal(activeItem.url)}
              activeOpacity={0.85}
            >
              <View style={styles.playCircleLg}>
                <Ionicons name="play" size={26} color="#111827" style={{ marginLeft: 2 }} />
              </View>
              <Text style={styles.nativeVideoTitle}>
                {formatSlotLabel(activeItem.slot, activeItem.mediaType)}
              </Text>
              <Text style={styles.nativeVideoSub}>Tap to play video</Text>
            </TouchableOpacity>
          )
        ) : (
          <TouchableOpacity
            style={styles.stageTouchable}
            onPress={() => setViewerOpen(true)}
            activeOpacity={0.92}
          >
            <Image
              source={{ uri: activeItem.url }}
              style={styles.heroMedia}
              resizeMode="cover"
            />
          </TouchableOpacity>
        )}

        {/* Top-right expand button */}
        <TouchableOpacity
          style={styles.expandBtn}
          onPress={() => {
            if (activeItem.mediaType === 'video' && Platform.OS !== 'web') {
              openVideoExternal(activeItem.url);
            } else {
              setViewerOpen(true);
            }
          }}
          activeOpacity={0.8}
          accessibilityLabel="Expand media"
        >
          <Ionicons name="expand-outline" size={16} color="#FFFFFF" />
        </TouchableOpacity>

        {/* Bottom overlay caption (for images, or top-left tag for web video so it doesn't cover video controls) */}
        <View
          style={[
            styles.captionBadge,
            activeItem.mediaType === 'video' && Platform.OS === 'web'
              ? styles.captionBadgeTop
              : styles.captionBadgeBottom,
          ]}
          pointerEvents="none"
        >
          <Ionicons
            name={activeItem.mediaType === 'video' ? 'videocam' : 'camera'}
            size={12}
            color="#C8F23A"
          />
          <Text style={styles.captionText}>
            {formatSlotLabel(activeItem.slot, activeItem.mediaType)}
          </Text>
          <Text style={styles.captionCounter}>
            {selectedIndex + 1}/{items.length}
          </Text>
        </View>
      </View>

      {/* Thumbnails Strip */}
      {items.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.thumbStrip}
        >
          {items.map((item, idx) => {
            const isSelected = idx === selectedIndex;
            const isVideo = item.mediaType === 'video';
            return (
              <TouchableOpacity
                key={item.id || `${item.slot}-${idx}`}
                style={[styles.thumbItem, isSelected && styles.thumbItemActive]}
                onPress={() => setSelectedIndex(idx)}
                activeOpacity={0.82}
              >
                {isVideo ? (
                  <View style={styles.videoThumb}>
                    <Ionicons name="play-circle" size={24} color="#C8F23A" />
                    <Text style={styles.videoThumbTag}>VIDEO</Text>
                  </View>
                ) : (
                  <Image
                    source={{ uri: item.url }}
                    style={styles.thumbImage}
                    resizeMode="cover"
                  />
                )}
                <View style={styles.thumbLabelBar}>
                  <Text style={styles.thumbLabelText} numberOfLines={1}>
                    {formatSlotLabel(item.slot, item.mediaType)}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Fullscreen Media Lightbox */}
      <Modal
        visible={viewerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setViewerOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>
                {formatSlotLabel(activeItem.slot, activeItem.mediaType)}
              </Text>
              <Text style={styles.modalSub}>
                {selectedIndex + 1} of {items.length}
                {activeItem.originalFilename ? ` · ${activeItem.originalFilename}` : ''}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setViewerOpen(false)}
              activeOpacity={0.8}
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.modalBody}>
            {activeItem.mediaType === 'video' ? (
              Platform.OS === 'web' ? (
                React.createElement('video', {
                  key: `modal-${activeItem.url}`,
                  src: activeItem.url,
                  controls: true,
                  autoPlay: true,
                  playsInline: true,
                  style: {
                    width: '100%',
                    height: '100%',
                    maxHeight: '75vh',
                    objectFit: 'contain',
                  },
                })
              ) : (
                <TouchableOpacity
                  style={styles.nativeVideoPoster}
                  onPress={() => openVideoExternal(activeItem.url)}
                >
                  <View style={styles.playCircleLg}>
                    <Ionicons name="play" size={28} color="#111827" />
                  </View>
                  <Text style={styles.nativeVideoSub}>Open video player</Text>
                </TouchableOpacity>
              )
            ) : (
              <Image
                source={{ uri: activeItem.url }}
                style={styles.modalImage}
                resizeMode="contain"
              />
            )}
          </View>

          {items.length > 1 ? (
            <View style={styles.modalNavRow}>
              <TouchableOpacity
                style={styles.modalNavBtn}
                onPress={() =>
                  setSelectedIndex((prev) => (prev - 1 + items.length) % items.length)
                }
              >
                <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
                <Text style={styles.modalNavText}>Previous</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalNavBtn}
                onPress={() => setSelectedIndex((prev) => (prev + 1) % items.length)}
              >
                <Text style={styles.modalNavText}>Next</Text>
                <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (theme: ThemePalette, isDark: boolean) =>
  StyleSheet.create({
    container: {
      backgroundColor: isDark ? theme.card : '#FFFFFF',
      borderRadius: 20,
      padding: 14,
      gap: 10,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    headerTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '800',
    },
    headerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    countSummary: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    refreshIconBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: isDark ? theme.cardElevated : '#F1F5F9',
      alignItems: 'center',
      justifyContent: 'center',
    },
    stageWrap: {
      width: '100%',
      height: 210,
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: '#0B0C0E',
      position: 'relative',
    },
    stageTouchable: {
      width: '100%',
      height: '100%',
    },
    heroMedia: {
      width: '100%',
      height: '100%',
    },
    webVideoWrap: {
      width: '100%',
      height: '100%',
      backgroundColor: '#0B0C0E',
    },
    nativeVideoPoster: {
      width: '100%',
      height: '100%',
      backgroundColor: '#111827',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    playCircleLg: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: '#C8F23A',
      alignItems: 'center',
      justifyContent: 'center',
    },
    nativeVideoTitle: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',
    },
    nativeVideoSub: {
      color: '#9CA3AF',
      fontSize: 12,
      fontWeight: '600',
    },
    expandBtn: {
      position: 'absolute',
      top: 10,
      right: 10,
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: 'rgba(15, 23, 42, 0.72)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    captionBadge: {
      position: 'absolute',
      left: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: 'rgba(15, 23, 42, 0.78)',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
    },
    captionBadgeBottom: {
      bottom: 10,
    },
    captionBadgeTop: {
      top: 10,
    },
    captionText: {
      color: '#FFFFFF',
      fontSize: 11.5,
      fontWeight: '700',
    },
    captionCounter: {
      color: '#CBD5E1',
      fontSize: 11,
      fontWeight: '600',
    },
    thumbStrip: {
      gap: 8,
      paddingTop: 2,
    },
    thumbItem: {
      width: 78,
      height: 66,
      borderRadius: 12,
      overflow: 'hidden',
      borderWidth: 2,
      borderColor: 'transparent',
      backgroundColor: isDark ? '#0B0C0E' : '#E2E8F0',
      position: 'relative',
    },
    thumbItemActive: {
      borderColor: '#C8F23A',
    },
    thumbImage: {
      width: '100%',
      height: '100%',
    },
    videoThumb: {
      width: '100%',
      height: '100%',
      backgroundColor: '#111827',
      alignItems: 'center',
      justifyContent: 'center',
      paddingBottom: 12,
    },
    videoThumbTag: {
      color: '#C8F23A',
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 0.6,
    },
    thumbLabelBar: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: 'rgba(15, 23, 42, 0.75)',
      paddingHorizontal: 4,
      paddingVertical: 2,
    },
    thumbLabelText: {
      color: '#FFFFFF',
      fontSize: 9.5,
      fontWeight: '700',
      textAlign: 'center',
    },
    emptyCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: isDark ? theme.card : '#FFFFFF',
      borderRadius: 18,
      padding: 14,
    },
    emptyIconCircle: {
      width: 42,
      height: 42,
      borderRadius: 14,
      backgroundColor: isDark ? theme.cardElevated : '#F1F5F9',
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyCopy: {
      flex: 1,
      gap: 2,
    },
    emptyTitle: {
      color: theme.textPrimary,
      fontSize: 13.5,
      fontWeight: '800',
    },
    emptySub: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 16,
    },
    syncMiniBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: isDark ? theme.cardElevated : '#F1F5F9',
    },
    syncMiniText: {
      color: theme.textPrimary,
      fontSize: 11.5,
      fontWeight: '700',
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.94)',
      paddingTop: 20,
      paddingBottom: 24,
      paddingHorizontal: 16,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: 12,
    },
    modalTitle: {
      color: '#FFFFFF',
      fontSize: 16,
      fontWeight: '800',
    },
    modalSub: {
      color: '#94A3B8',
      fontSize: 12,
      marginTop: 2,
    },
    modalCloseBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: 'rgba(255,255,255,0.12)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalBody: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalImage: {
      width: '100%',
      height: '100%',
    },
    modalNavRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 12,
      paddingTop: 12,
    },
    modalNavBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 12,
      borderRadius: 14,
      backgroundColor: 'rgba(255,255,255,0.12)',
    },
    modalNavText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
  });
