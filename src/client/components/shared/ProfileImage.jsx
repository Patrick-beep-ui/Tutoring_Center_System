import React, { useEffect, useState } from 'react';
import api from '../../axiosService';

export function canEditPicture(user, id) {
  return Boolean(id && user) && (String(user.user_id) === String(id) || ['admin', 'dev'].includes(user.role));
}

export default function ProfileImage({ userId, revision = 0, legacySrc, ...props }) {
  const [photo, setPhoto] = useState(null);
  const fallback = '/profile/profile.webp';

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    let url;
    api.get(`/profile-images/${userId}`, { responseType: 'blob', signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted || data.type !== 'image/webp') return;
        url = URL.createObjectURL(data);
        setPhoto({ userId, revision, url });
      })
      .catch(error => {
        if (!controller.signal.aborted && error.response?.status === 404 && legacySrc) {
          setPhoto({ userId, revision, url: legacySrc });
        }
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [userId, revision, legacySrc]);

  const src = photo?.userId === userId && photo?.revision === revision ? photo.url : fallback;
  return <img {...props} src={src} onError={event => {
    if (event.currentTarget.getAttribute('src') !== fallback) event.currentTarget.src = fallback;
  }} />;
}
