import { debugRecorder } from './debugRecorder';

/** Downloads the finished recording as one JSON file (nothing is uploaded). */
export function saveRecording(note: string): void {
  const blob = new Blob([debugRecorder.build(note)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kubiro-debug-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
