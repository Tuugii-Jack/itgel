import { describe, expect, it } from 'vitest';
import { mailTemplates } from '../src/services/mail.js';
import { escapeHtml, officialEmailHtml, otpCodeHtml } from '../src/services/mailLayout.js';

describe('mailLayout', () => {
  it('HTML тусгай тэмдэгтийг escape хийнэ', () => {
    expect(escapeHtml('A <b> & "x"')).toBe('A &lt;b&gt; &amp; &quot;x&quot;');
  });

  it('албан загварт лого, нэр, подпис орно', () => {
    const html = officialEmailHtml({
      preheader: 'preview',
      heading: 'Гарчиг',
      bodyHtml: '<p>Бие</p>',
      logoSrc: 'cid:itgel-logo@itgelshop.mn',
    });
    expect(html).toContain('cid:itgel-logo@itgelshop.mn');
    expect(html).toContain('Итгэл');
    expect(html).toContain('Захиалгын дэлгүүр');
    expect(html).toContain('itgelshop.mn');
    expect(html).toContain('Хүндэтгэсэн');
  });

  it('OTP код HTML-д escape хийгдэнэ', () => {
    expect(otpCodeHtml('12<34')).toContain('12&lt;34');
  });
});

describe('mailTemplates', () => {
  it('баталгаажуулах захидалд код, лого орно', () => {
    const mail = mailTemplates.verify('482910');
    expect(mail.subject).toMatch(/^Итгэл — /);
    expect(mail.text).toContain('482910');
    expect(mail.html).toContain('482910');
    expect(mail.html).toContain('Итгэл');
    expect(mail.html).toMatch(/cid:itgel-logo@itgelshop\.mn|itgelshop\.mn\/logo\.png/);
  });

  it('захиалгын нэр, барааг escape хийнэ; гарчигт бараа нь гарна', () => {
    const mail = mailTemplates.orderPlaced('Модон ор & ширээ', 'Бат <script>');
    expect(mail.subject).toBe('Итгэл — Төлбөр орлоо: Модон ор & ширээ');
    // ADMIN дутуу төлбөртэй оруулсан бол төлбөр орсон гэж хэлэхгүй.
    const placed = mailTemplates.orderPlaced('Ширээ', 'Бат', 45_000);
    expect([placed.subject, placed.text.includes('Төлөх үлдэгдэл 45,000₮')]).toEqual(['Итгэл — Захиалга бүртгэгдлээ: Ширээ', true]);
    expect(mail.html).toContain('Модон ор &amp; ширээ');
    expect(mail.html).toContain('Бат &lt;script&gt;');
    expect(mail.html).not.toContain('<script>');
  });
});
