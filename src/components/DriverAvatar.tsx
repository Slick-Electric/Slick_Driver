import React, { useEffect, useState } from 'react';
import { Image, type ImageStyle, type StyleProp } from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DEFAULT_USER_IMAGE = require('../../assets/user-profile.jpg');

interface DriverAvatarProps {
  uri?: string | null;
  style?: StyleProp<ImageStyle>;
}

/**
 * Renders the logged-in driver's photo from Slick Admin/Supabase and falls back
 * to the bundled default avatar if missing or if the image fails to load.
 */
export const DriverAvatar: React.FC<DriverAvatarProps> = ({ uri, style }) => {
  const cleanUri = typeof uri === 'string' ? uri.trim() : '';
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
  }, [cleanUri]);

  return (
    <Image
      source={cleanUri && !loadFailed ? { uri: cleanUri } : DEFAULT_USER_IMAGE}
      style={style}
      resizeMode="cover"
      onError={() => setLoadFailed(true)}
    />
  );
};
