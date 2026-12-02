// Keep third-party playback on each publisher's supported embed endpoint.
export function embeddedMedia(work) {
  const media = work?.media;
  if (!media?.embedUrl) return null;
  try {
    const url = new URL(media.embedUrl);
    const hosts = {
      youtube: 'www.youtube-nocookie.com',
      bandcamp: 'bandcamp.com',
      soundcloud: 'w.soundcloud.com',
      drive: 'drive.google.com',
    };
    if (url.protocol !== 'https:' || hosts[media.kind] !== url.hostname) return null;
    return { ...media, embedUrl: url.href };
  } catch { return null; }
}

export function hasPlayableMedia(work) {
  return Boolean(work?.audio || work?.audioUrl || embeddedMedia(work));
}
