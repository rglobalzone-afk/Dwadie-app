import React, { useRef, useState } from 'react';
import { Camera, Loader2, Trash2, Upload, User } from 'lucide-react';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const TARGET_SIZE = 256;

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_TYPES.includes(file.type)) {
      reject(new Error('Please choose a JPG, PNG, or WebP image.'));
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      reject(new Error('Image is too large. Please pick a photo under 10 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = TARGET_SIZE;
        canvas.height = TARGET_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process image in this browser.'));
          return;
        }
        // Center-crop square so portraits and shop logos fill the circular avatar cleanly
        const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
        const sx = ((img.naturalWidth || img.width) - side) / 2;
        const sy = ((img.naturalHeight || img.height) - side) / 2;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

interface AvatarUploadFieldProps {
  value?: string | null;
  initials?: string;
  label?: string;
  helperText?: string;
  busy?: boolean;
  variant?: 'form' | 'avatar';
  onChange: (dataUrl: string | null) => void | Promise<void>;
}

export function AvatarUploadField({
  value,
  initials = '',
  label = 'Profile Picture (optional)',
  helperText = 'JPG, PNG, or WebP · automatically resized',
  busy = false,
  variant = 'form',
  onChange,
}: AvatarUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setProcessing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      await onChange(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      setProcessing(false);
    }
  };

  const handleRemove = async () => {
    setError('');
    setProcessing(true);
    try {
      await onChange(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove photo.');
    } finally {
      setProcessing(false);
    }
  };

  const isWorking = busy || processing;

  if (variant === 'avatar') {
    return (
      <div className="flex flex-col items-center shrink-0 gap-1.5">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileChange}
        />
        <div className="relative">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-[#07193f] to-[#1d4ed8] font-display text-2xl font-extrabold text-white overflow-hidden border-4 border-[#eef3fb] shadow-sm">
            {value ? (
              <img src={value} alt={label} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            ) : initials ? (
              initials
            ) : (
              <User className="h-8 w-8 text-white/80" />
            )}
          </div>
          <button
            type="button"
            disabled={isWorking}
            onClick={() => inputRef.current?.click()}
            title="Upload profile picture"
            aria-label="Upload profile picture"
            className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[#f5c418] text-[#07193f] shadow-sm hover:bg-amber-300 disabled:opacity-60"
          >
            {isWorking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
          </button>
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <button
            type="button"
            disabled={isWorking}
            onClick={() => inputRef.current?.click()}
            className="font-semibold text-[#07193f] hover:underline disabled:opacity-60"
          >
            {value ? 'Change photo' : 'Add photo'}
          </button>
          {value && (
            <button
              type="button"
              disabled={isWorking}
              onClick={handleRemove}
              className="text-rose-600 hover:underline disabled:opacity-60"
            >
              Remove
            </button>
          )}
        </div>
        {error && <p className="max-w-[140px] text-center text-[10px] text-rose-600">{error}</p>}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileChange}
      />
      <div className="flex items-center gap-3.5">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-[#07193f] text-sm font-bold text-[#f5c418] shadow-sm">
          {value ? (
            <img src={value} alt={label} className="h-full w-full object-cover" />
          ) : initials ? (
            initials
          ) : (
            <Camera className="h-5 w-5" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-slate-800">{label}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">{helperText}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isWorking}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#07193f] hover:bg-slate-100 disabled:opacity-60"
            >
              {isWorking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              {value ? 'Change Photo' : 'Upload Photo'}
            </button>
            {value && (
              <button
                type="button"
                disabled={isWorking}
                onClick={handleRemove}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-60"
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </button>
            )}
          </div>
          {error && <p className="mt-1.5 text-[11px] font-medium text-rose-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}
