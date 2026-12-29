// Imported first by main.tsx: the storage must be taken away before any other module reads it.
import { embedded, enterEmbedMode } from './mode';

if (embedded) enterEmbedMode();
