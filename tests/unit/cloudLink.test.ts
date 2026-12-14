import { describe, expect, it } from 'vitest';
import {
  buildOpenLink,
  driveFileId,
  driveFolderId,
  dropboxDirectUrl,
  extensionFromBytes,
  fileNameFromContentDisposition,
  fileNameFromUrl,
  oneDriveShareToken,
  parseCloudLink,
  readOpenParams,
  resolveFileName,
} from '../../src/utils/cloudLink';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz_-0123';

describe('cloudLink', () => {
  it('reads every common Google Drive link form', () => {
    expect(driveFileId(`https://drive.google.com/file/d/${ID}/view?usp=sharing`)).toBe(ID);
    expect(driveFileId(`https://drive.google.com/file/u/0/d/${ID}/edit`)).toBe(ID);
    expect(driveFileId(`https://drive.google.com/open?id=${ID}`)).toBe(ID);
    expect(driveFileId(`https://drive.google.com/open?id=${ID}&usp=drive_fs`)).toBe(ID);
    expect(driveFileId(`https://drive.google.com/uc?export=download&id=${ID}`)).toBe(ID);
    expect(driveFileId(`https://drive.usercontent.google.com/download?id=${ID}&export=download`)).toBe(ID);
    expect(driveFileId('https://drive.google.com/drive/folders/' + ID)).toBeNull();
    expect(driveFileId('https://example.com/file/d/' + ID)).toBeNull();
    expect(driveFileId('javascript:alert(1)')).toBeNull();
  });
  it('reads Drive folder links in every form and classifies them', () => {
    for (const u of [
      `https://drive.google.com/drive/folders/${ID}`,
      `https://drive.google.com/drive/folders/${ID}?usp=sharing`,
      `https://drive.google.com/drive/u/0/folders/${ID}`,
    ]) {
      expect(driveFolderId(u)).toBe(ID);
      expect(parseCloudLink(u)).toMatchObject({ provider: 'drivefolder', folderId: ID });
    }
    expect(driveFolderId(`https://example.com/drive/folders/${ID}`)).toBeNull();
    expect(driveFolderId(`https://drive.google.com/file/d/${ID}/view`)).toBeNull();
  });
  it('turns Dropbox share links into the direct-content host', () => {
    expect(dropboxDirectUrl('https://www.dropbox.com/s/abc123/plan.ifc?dl=0')).toBe('https://dl.dropboxusercontent.com/s/abc123/plan.ifc');
    expect(dropboxDirectUrl('https://www.dropbox.com/scl/fi/xyz/plan.ifc?rlkey=K&dl=0')).toBe(
      'https://dl.dropboxusercontent.com/scl/fi/xyz/plan.ifc?rlkey=K',
    );
    expect(dropboxDirectUrl('https://example.com/a')).toBeNull();
  });
  it('classifies links and rejects non-http(s)', () => {
    expect(parseCloudLink(`https://drive.google.com/file/d/${ID}/view`)?.provider).toBe('drive');
    expect(parseCloudLink('https://www.dropbox.com/s/a/b.ifc?dl=0')?.provider).toBe('dropbox');
    expect(parseCloudLink('https://1drv.ms/u/s!Abc')?.provider).toBe('onedrive');
    expect(parseCloudLink('https://example.com/a.ifc')?.provider).toBe('direct');
    expect(parseCloudLink('file:///etc/passwd')).toBeNull();
    expect(parseCloudLink('data:text/plain,hi')).toBeNull();
    expect(parseCloudLink('not a url')).toBeNull();
  });
  it('builds and reads open links, repeated parameters included', () => {
    const link = buildOpenLink('https://niricaco.github.io/Kubiro/', [`https://drive.google.com/file/d/${ID}/view`, 'https://example.com/b.ifc?x=1&y=2']);
    const search = new URL(link).search;
    expect(readOpenParams(search)).toEqual([`https://drive.google.com/file/d/${ID}/view`, 'https://example.com/b.ifc?x=1&y=2']);
    expect(readOpenParams('?open=javascript:alert(1)&open=ftp://x/y')).toEqual([]);
  });
  it('encodes the OneDrive sharing token', () => {
    expect(oneDriveShareToken('https://1drv.ms/u/s!Abc')).toBe('u!aHR0cHM6Ly8xZHJ2Lm1zL3Uvcy FBYmM='.replace(' ', '').replace(/=+$/, ''));
  });
  it('reads file names from headers and URLs', () => {
    expect(fileNameFromContentDisposition('attachment; filename="Apánka rajz.dwg"')).toBe('Apánka rajz.dwg');
    expect(fileNameFromContentDisposition("attachment; filename*=UTF-8''Ap%C3%A1nka.dwg")).toBe('Apánka.dwg');
    expect(fileNameFromContentDisposition(null)).toBeNull();
    expect(fileNameFromUrl('https://example.com/x/Plan%201.ifc?a=1')).toBe('Plan 1.ifc');
    expect(fileNameFromUrl('https://example.com/download')).toBeNull();
  });
  it('detects formats from the first bytes when the name does not tell', () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(extensionFromBytes(enc('%PDF-1.7'))).toBe('pdf');
    expect(extensionFromBytes(enc('AC1027xxxx'))).toBe('dwg');
    expect(extensionFromBytes(enc("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));"))).toBe('ifc');
    expect(extensionFromBytes(enc("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN'));"))).toBe('step');
    expect(extensionFromBytes(enc('  0\nSECTION\n  2\nHEADER'))).toBe('dxf');
    expect(extensionFromBytes(enc('hello'))).toBeNull();
    expect(resolveFileName('download', enc('%PDF-1.4'))).toBe('download.pdf');
    expect(resolveFileName('plan.IFC', enc('x'))).toBe('plan.IFC');
  });
});
