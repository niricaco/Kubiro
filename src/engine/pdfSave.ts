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

/** Changes whenever something typed, drawn, highlighted, placed or filled in changes; empty while there is nothing. */
export const editsHash = (pdf: EditablePdf): string => pdf.annotationStorage.serializable.hash;

/** The edits as they are now. Taken while the viewer is still on the page: off it, the colour of typed text is lost. */
export const takeEdits = (pdf: EditablePdf): Serialized => pdf.annotationStorage.serializable;

/** The file with everything that was added in the viewer. */
export async function savePdfEdits(pdf: EditablePdf, own: Serialized = takeEdits(pdf)): Promise<Uint8Array> {
  const storage = pdf.annotationStorage;
  const { map, bitmaps } = own.map ? withTextPictures(own.map) : { map: null, bitmaps: [] };
  // saveDocument() reads the edits from the storage once, at its start: for that moment it gets the prepared ones
  Object.defineProperty(storage, 'serializable', {
    configurable: true,
    get: (): Serialized => ({ map, hash: own.hash, transfer: [...(own.transfer ?? []), ...bitmaps] }),
  });
  try {
    return await pdf.saveDocument();
  } finally {
    delete (storage as { serializable?: unknown }).serializable;
  }
}
