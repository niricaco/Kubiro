import { withTextPictures, type SerializedEdit } from './pdfTextImage';

interface Serialized {
  map: Map<string, SerializedEdit> | null;
  hash: string;
  transfer?: Transferable[];
}
interface EditablePdf {
  annotationStorage: { readonly size: number; readonly serializable: Serialized };
  saveDocument(): Promise<Uint8Array>;
}

const EDITOR_KEY = 'pdfjs_internal_editor_';

/**
 * The edits as they are now; the hash is empty while there is nothing. Taken while the viewer is still on the page: off
 * it, the colour of typed text is lost. Drawing a form already puts values into the storage (the unselected buttons of a
 * radio group), so form values count only once the user has touched the form.
 */
export function takeEdits(pdf: EditablePdf, formTouched: boolean): Serialized {
  const own = pdf.annotationStorage.serializable;
  if (formTouched || [...(own.map?.keys() ?? [])].some((k) => k.startsWith(EDITOR_KEY))) return own;
  return { map: null, hash: '' };
}

/** The file with everything that was added in the viewer. */
export async function savePdfEdits(pdf: EditablePdf, own: Serialized): Promise<Uint8Array> {
  const storage = pdf.annotationStorage;
  const { map, bitmaps } = own.map ? withTextPictures(own.map) : { map: null, bitmaps: [] };
  // saveDocument() reads the edits from the storage once, before it returns: only for that moment it gets the prepared
  // ones, so that whatever is added while the file is being written is still seen afterwards
  Object.defineProperty(storage, 'serializable', {
    configurable: true,
    get: (): Serialized => ({ map, hash: own.hash, transfer: [...(own.transfer ?? []), ...bitmaps] }),
  });
  let written: Promise<Uint8Array>;
  try {
    written = pdf.saveDocument();
  } finally {
    delete (storage as { serializable?: unknown }).serializable;
  }
  return written;
}
