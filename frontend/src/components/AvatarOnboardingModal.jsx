import React, { useContext, useState, useRef, useEffect } from 'react';
import userContext from '../contexts/UserContext/userContext';
import { getSafeMediaUrl } from '../contexts/Api.js';
import { FiCamera, FiCheck, FiArrowRight } from 'react-icons/fi';
import { toast } from 'react-toastify';

const AvatarOnboardingModal = () => {
  const {
    user,
    showAvatarOnboarding,
    skipAvatarOnboarding,
    completeAvatarOnboarding,
    UploadImg,
    GetUser,
  } = useContext(userContext);

  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!showAvatarOnboarding) return null;

  const handleFileChange = (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    if (!selected.type.startsWith('image/')) {
      toast.error('Please select a valid image file (PNG, JPG, WebP, or GIF).');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
  };

  const handleUpload = async () => {
    if (!file) {
      toast.info('Select a photo first or click "Skip for now".');
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('avtar', file);
      await UploadImg(formData);
      await GetUser();
      toast.success('Profile picture updated!');
      completeAvatarOnboarding();
    } catch (err) {
      toast.error(err.message || 'Failed to upload profile picture');
    } finally {
      setUploading(false);
    }
  };

  const handleSkip = () => {
    skipAvatarOnboarding();
    toast.info('You can add a profile picture anytime from Account Settings.');
  };

  const currentAvatar = previewUrl || getSafeMediaUrl(user?.avtar) || '/avtar.png';

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-[var(--c-overlay)] backdrop-blur-md px-4 py-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-onboarding-title"
    >
      <div className="relative w-full max-w-md bg-[var(--c-surface)] text-[var(--c-text)] border border-[var(--c-border)] rounded-2xl sm:rounded-3xl p-6 sm:p-7 shadow-2xl animate-fadeIn">
        <div className="text-[11px] font-bold uppercase tracking-wider text-[#2858E8] mb-1">
          Step 3 of 3 — Optional
        </div>
        <h2 id="avatar-onboarding-title" className="text-lg sm:text-xl font-bold font-display text-[var(--c-text)]">
          Add a Profile Picture
        </h2>
        <p className="text-xs text-[var(--c-text-2)] mt-1 mb-5">
          Personalize your profile so friends recognize you easily, or skip this step for now.
        </p>

        <div className="flex flex-col items-center gap-4 mb-6">
          <div className="relative">
            <img
              src={currentAvatar}
              alt={user?.name || 'Profile preview'}
              className="w-28 h-28 rounded-full object-cover border-2 border-[#2858E8]/40 shadow-md"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="absolute bottom-0 right-0 p-2 rounded-full bg-[#2858E8] hover:bg-[#173BB5] text-white shadow-md transition cursor-pointer"
              aria-label="Choose profile picture"
            >
              <FiCamera className="text-sm" />
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 rounded-xl border border-[var(--c-line)] bg-[var(--c-panel)] hover:bg-[var(--c-hover)] text-xs font-semibold text-[var(--c-text)] transition cursor-pointer"
          >
            {file ? `Selected: ${file.name}` : 'Choose Image'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={handleSkip}
            disabled={uploading}
            className="flex-1 py-2.5 px-4 rounded-xl border border-[var(--c-line)] text-xs font-semibold text-[var(--c-text-2)] hover:text-[var(--c-text)] hover:bg-[var(--c-hover)] transition cursor-pointer disabled:opacity-50"
          >
            Skip for now
          </button>
          <button
            type="button"
            onClick={handleUpload}
            disabled={uploading || !file}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#2858E8] hover:bg-[#173BB5] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            {uploading ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <>
                <FiCheck className="text-sm" />
                <span>Upload & Continue</span>
                <FiArrowRight className="text-sm" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AvatarOnboardingModal;
