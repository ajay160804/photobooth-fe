import type { Template } from '@/types';
import { API_INDEX, BACKEND_BASE } from '@/config/api';

export async function fetchTemplates(): Promise<Template[]> {
  const API_URL = `${API_INDEX}/Templates`;

  const res = await fetch(API_URL);
  const json = await res.json();

  if (!json.status) {
    throw new Error(json.message || 'Failed to fetch templates');
  }

  const isRelativeBackend = BACKEND_BASE.startsWith('/');

  const data = (json.data as Template[]).map((t) => {
    if (t.templateImage && isRelativeBackend && typeof window !== 'undefined') {
      try {
        const u = new URL(t.templateImage, window.location.origin);
        u.protocol = window.location.protocol;
        u.hostname = window.location.hostname;
        u.port = window.location.port;
        t.templateImage = u.toString();
      } catch {
        // ignore
      }
    }
    return t;
  });

  return data;
}
