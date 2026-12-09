/**
 * Studio-quality 3D preset avatars stored in /public/avatars/.
 */

export const PRESET_AVATARS = [
  { id: 'avatar-1', label: 'Aarav', src: '/avatars/avatar-1.png' },
  { id: 'avatar-2', label: 'Meera', src: '/avatars/avatar-2.png' },
  { id: 'avatar-3', label: 'Rohan', src: '/avatars/avatar-3.png' },
  { id: 'avatar-4', label: 'Ananya', src: '/avatars/avatar-4.png' },
  { id: 'avatar-5', label: 'Kabir', src: '/avatars/avatar-5.png' },
  { id: 'avatar-6', label: 'Diya', src: '/avatars/avatar-6.png' },
  { id: 'avatar-7', label: 'Vikram', src: '/avatars/avatar-7.png' },
  { id: 'avatar-8', label: 'Sana', src: '/avatars/avatar-8.png' },
];

export function getPresetAvatarPreviewUrl(preset) {
  return preset?.src || '';
}

/** Read a preset PNG avatar into a PNG data URL for Drupal avatar upload. */
export async function presetAvatarToPngDataUrl(preset) {
  if (!preset?.src || typeof window === 'undefined') {
    throw new Error('Invalid preset avatar');
  }
  const res = await fetch(preset.src, { cache: 'force-cache' });
  if (!res.ok) {
    throw new Error(`Could not load avatar (${res.status})`);
  }
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not convert avatar image'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read avatar image'));
    reader.readAsDataURL(blob);
  });
}
