// Pure helpers for CAD text: strips MTEXT formatting codes and maps %% control codes.

/**
 * Stacked fractions, `\S1/2;` (also with ^ or #): "1/2". The text comes from the file, so each part of it is read once: only
 * what stands before the last ";" can hold one, and a code without a separator before its ";" stays as it is.
 */
function unstack(s: string): string {
  const end = s.lastIndexOf(';') + 1;
  return (
    s.slice(0, end).replace(/\\S([^;]*);/g, (whole, body: string) => {
      const at = body.search(/[/^#]/);
      return at < 0 ? whole : `${body.slice(0, at)}/${body.slice(at + 1)}`;
    }) + s.slice(end)
  );
}

/** Plain text lines of an MTEXT / TEXT string (formatting codes removed). */
export function cleanCadText(raw: string, mtext = true): string[] {
  let s = raw ?? '';
  if (mtext) {
    const codes = s
      // some writers double every backslash: fold doubled code introducers back to single ones
      .replace(/\\\\(?=[fFhHcCqQwWtTaApPlLoOkKsS~])/g, '\\')
      .replace(/\\\\/g, '\u0001') // escaped backslash
      .replace(/\\([{}])/g, '$1')
      // lowercase \p...; is a paragraph FORMAT (indent, alignment such as \pxqc;), only capital \P breaks the line
      .replace(/\\p[^;\\]*;/g, '')
      .replace(/\\P/g, '\n')
      .replace(/\\~/g, ' ')
      // codes that carry a value up to ';': font, height, colour, oblique, width, tracking, alignment
      .replace(/\\[fFhHcCqQwWtTaA][^;\\]*;/g, '');
    s = unstack(codes)
      .replace(/\\[aA]\d+[;/]?/g, '') // alignment code with a stray terminator, e.g. "\A1/"
      .replace(/\\[LlOoKk]/g, '')
      .replace(/[{}]/g, '')
      // codes whose backslash was lost by the writer, e.g. "qc;", "xqc;", "t0;"
      .replace(/(^|\s)[xX]?[qQ][cClLrRjJ];/g, '$1')
      .replace(/(^|\s)[tT]\d+;/g, '$1')
      .replace(/\u0001/g, '\\');
  }
  s = s
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[uUoO]/g, '')
    .replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(parseInt(n, 10)));
  return s
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l, i, a) => l.length > 0 || a.length > 1)
    .filter((l) => l.length > 0);
}
