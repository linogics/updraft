import { m } from '#lib/paraglide/messages';

function fileName(url: URL, res: Response): string {
  const disposition = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '');
  const raw = disposition?.[1] ?? url.pathname.split('/').pop() ?? '';
  try {
    return decodeURIComponent(raw) || 'track';
  } catch {
    return raw || 'track';
  }
}

/** Downloads a track from an http or https link. Format detection happens later, on the content. */
export async function fetchTrackFile(link: string): Promise<File> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new Error(m.track_url_invalid());
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(m.track_url_invalid());
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    // A network failure and a CORS block look the same to the page.
    throw new Error(m.track_url_blocked());
  }

  if (!res.ok) throw new Error(m.track_url_status({ status: res.status }));
  return new File([await res.blob()], fileName(url, res));
}
