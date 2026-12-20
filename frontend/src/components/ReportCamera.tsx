import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';

type Props = {
  onCapture: (file: File) => void;
  onCancel: () => void;
};

export function ReportCamera({ onCapture, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const modal = dialog.current!;
    const preview = video.current!;
    let closed = false;
    let stream: MediaStream | undefined;
    const stop = () => {
      stream?.getTracks().forEach(track => track.stop());
      preview.srcObject = null;
    };
    const interrupted = () => {
      stop();
      if (!closed) setError('Camera stopped. Close this window and try again or choose a photo.');
    };

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Live camera needs HTTPS or localhost and a supported browser. You can still choose a photo.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        // Permission may have been granted after the user dismissed the dialog.
        if (closed || document.hidden) return stop();
        stream.getVideoTracks()[0]?.addEventListener('ended', interrupted, { once: true });
        preview.srcObject = stream;
        await preview.play();
      } catch (err) {
        stop();
        if (closed) return;
        setError(err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera access was denied. Allow camera access in your browser or choose a photo.'
          : 'Could not open the camera. Check that it is available or choose a photo.');
      }
    }

    const hide = () => {
      if (document.hidden) interrupted();
    };
    modal.showModal();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', interrupted);
    // Skip the transient mount during React Strict Mode setup.
    queueMicrotask(() => { if (!closed) void start(); });
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', interrupted);
      stream?.getVideoTracks()[0]?.removeEventListener('ended', interrupted);
      stop();
      modal.close();
    };
  }, []);

  function capture() {
    const preview = video.current;
    if (!preview || !preview.videoWidth || !preview.videoHeight || saving) return;
    setSaving(true);
    const scale = Math.min(1, 1920 / Math.max(preview.videoWidth, preview.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(preview.videoWidth * scale);
    canvas.height = Math.round(preview.videoHeight * scale);
    const failed = () => {
      setSaving(false);
      setError('Could not save this photo. Close the camera and try again or choose a photo.');
      const stream = preview.srcObject as MediaStream | null;
      stream?.getTracks().forEach(track => track.stop());
    };
    try {
      const context = canvas.getContext('2d');
      if (!context) return failed();
      context.drawImage(preview, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => {
        if (!dialog.current?.open || !preview.srcObject) return;
        if (!blob?.size || blob.size > 5 * 1024 * 1024) return failed();
        onCapture(new File([blob], 'report-' + Date.now() + '.jpg', { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.88);
    } catch {
      failed();
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="report-camera-title"
      onCancel={onCancel}
      className="m-auto w-[94vw] max-w-lg rounded-2xl border border-line bg-bg text-ink p-4 backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between mb-3">
        <h3 id="report-camera-title" className="font-headline font-bold">Photograph the waste</h3>
        <button type="button" aria-label="Close camera" onClick={onCancel}
          className="flex size-11 items-center justify-center rounded-full hover:bg-ink/10">
          <X size={20} />
        </button>
      </div>
      <video ref={video} muted playsInline onPlaying={() => setReady(true)}
        aria-label="Live camera preview" hidden={!!error}
        className="w-full max-h-[60dvh] rounded-xl bg-black object-contain" />
      {error ? <p role="alert" className="py-4 text-sm">{error}</p> : (
        <button type="button" disabled={!ready || saving} onClick={capture}
          className="mt-4 flex w-full min-h-12 items-center justify-center gap-2 rounded-xl bg-accent text-bg font-bold disabled:opacity-60">
          {ready && !saving ? <Camera size={20} /> : <Loader2 className="animate-spin" size={20} />}
          {saving ? 'Saving…' : ready ? 'Capture photo' : 'Starting camera…'}
        </button>
      )}
    </dialog>
  );
}
