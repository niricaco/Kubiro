import { describe, expect, it } from 'vitest';
import { fillShareLink, mailtoHref, templateFromShareText } from '../../src/utils/shareMessage';

const LINK = 'https://niricaco.github.io/Kubiro/?open=x';

describe('share message templates', () => {
  it('fills the placeholder with the link', () => {
    expect(fillShareLink('a {link} b {link}', LINK)).toBe(`a ${LINK} b ${LINK}`);
  });

  it('keeps the text as it is without a link', () => {
    expect(fillShareLink('a {link}', '')).toBe('a {link}');
  });

  it('turns an edited text back into a template with the placeholder', () => {
    const shown = fillShareLink('Hi\n{link}\nbye', LINK);
    expect(templateFromShareText(shown, LINK)).toBe('Hi\n{link}\nbye');
  });

  it('builds a mailto link with encoded subject and body', () => {
    const href = mailtoHref('Tárgy & more', 'Line 1\nLink: https://x.y/?a=1&b=2');
    expect(href.startsWith('mailto:?subject=')).toBe(true);
    expect(href).toContain('subject=T%C3%A1rgy%20%26%20more');
    expect(href).toContain('body=Line%201%0D%0ALink%3A%20https%3A%2F%2Fx.y%2F%3Fa%3D1%26b%3D2');
  });
  it('mailto uses CRLF line breaks and encodes accents', () => {
    const h = mailtoHref('Tárgy & más', 'a\nb');
    expect(h).toContain('subject=T%C3%A1rgy%20%26%20m%C3%A1s');
    expect(h).toContain('body=a%0D%0Ab');
  });
});
