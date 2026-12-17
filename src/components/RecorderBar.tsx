import React, { useSyncExternalStore } from 'react';
import { Circle } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { debugRecorder } from '../utils/debugRecorder';
import { saveRecording } from '../utils/debugRecordingFile';

const subscribe = (cb: () => void) => {
  const off = debugRecorder.subscribe(cb);
  const id = window.setInterval(cb, 1000);
  return () => {
    off();
    window.clearInterval(id);
  };
};

/** Always visible while a debug recording runs: it says so and stops and saves with one click. */
export const RecorderBar: React.FC = () => {
  const { t } = useTranslation();
  const active = useSyncExternalStore(subscribe, () => debugRecorder.active);
  const count = useSyncExternalStore(subscribe, () => debugRecorder.count());
  if (!active) return null;
  return (
    <div
      className="fixed left-3 bottom-3 z-[60] flex items-center gap-2 rounded-full bg-red-600/95 text-white text-xs font-semibold pl-3 pr-1.5 py-1 shadow-lg"
      data-testid="recorder-bar"
      role="status"
    >
      <Circle className="w-3 h-3 fill-white animate-pulse" />
      <span>{t.recorder.recording.replace('{n}', String(count))}</span>
      <button
        data-testid="recorder-stop"
        onClick={() => {
          debugRecorder.stop();
          saveRecording('');
        }}
        className="ml-1 px-2.5 py-0.5 rounded-full bg-white text-red-700 hover:bg-red-50"
      >
        {t.recorder.stopSave}
      </button>
    </div>
  );
};
