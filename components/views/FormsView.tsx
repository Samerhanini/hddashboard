'use client';

import { useEffect, useMemo, useState } from 'react';
import { useCrmContacts } from '@/lib/hooks';
import type { CrmContactRow } from '@/lib/types';
import { RULES } from '@/lib/validate';
import { LOI_SPECS, allFields, fmtDate as fmtLoiDate, initialValues, loiPlainText, val, type LoiKind, type LoiValues } from './loiTemplates';

type DocKind = 'nda' | 'loi' | LoiKind;
const LOI_KINDS: LoiKind[] = ['psa', 'jv', 'lease', 'dev'];
const isLoiKind = (d: DocKind | null): d is LoiKind => !!d && (LOI_KINDS as string[]).includes(d);

type Block = { kind: 'title' | 'h' | 'p' | 'sig'; text: string };

const blank = (v: string) => (v.trim() ? v.trim() : '__________');

const today = () => new Date().toISOString().slice(0, 10);

function fmtDate(iso: string): string {
  if (!iso.trim()) return '__________';
  const d = new Date(iso.trim() + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return iso.trim();
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

type NdaFields = { partyA: string; partyB: string; project: string; purpose: string; effectiveDate: string; termYears: string; governingLaw: string };
type LoiFields = { date: string; buyer: string; seller: string; propertyAddress: string; price: string; earnestMoney: string; dueDiligenceDays: string; closingDate: string; expirationDate: string };

function ndaDoc(f: NdaFields): Block[] {
  const term = blank(f.termYears);
  return [
    { kind: 'title', text: 'MUTUAL NON-DISCLOSURE AGREEMENT' },
    { kind: 'p', text: `This Mutual Non-Disclosure Agreement (this “Agreement”) is entered into as of ${fmtDate(f.effectiveDate)} (the “Effective Date”), by and between ${blank(f.partyA)} and ${blank(f.partyB)} (each a “Party” and collectively the “Parties”), in connection with ${blank(f.purpose)} relating to ${blank(f.project)} (the “Purpose”).` },
    { kind: 'p', text: '1. Confidential Information. “Confidential Information” means all non-public information disclosed by one Party to the other, whether orally, visually, in writing or electronically, that is designated as confidential or that reasonably should be understood to be confidential given the nature of the information and the circumstances of disclosure. It includes, without limitation, financial information, business and development plans, pricing, tenant information, and the existence and terms of the Parties’ discussions.' },
    { kind: 'p', text: '2. Obligations. Each Party shall (a) hold the other Party’s Confidential Information in strict confidence, (b) not disclose it to any person except its employees, advisors and representatives who need to know it for the Purpose and who are bound by confidentiality obligations at least as protective as those in this Agreement, and (c) use it solely for the Purpose.' },
    { kind: 'p', text: '3. Exclusions. Confidential Information does not include information that (a) is or becomes generally available to the public through no breach of this Agreement, (b) was already known to the receiving Party without a duty of confidentiality, (c) is received from a third party without a duty of confidentiality, or (d) is independently developed without use of the other Party’s Confidential Information.' },
    { kind: 'p', text: '4. No License; No Obligation. Nothing in this Agreement grants any license or right in any Confidential Information, nor obligates either Party to enter into any transaction.' },
    { kind: 'p', text: `5. Term. This Agreement applies to Confidential Information disclosed during the ${term}-year period following the Effective Date, and each Party’s obligations under Section 2 survive for ${term} years after the last disclosure.` },
    { kind: 'p', text: '6. Return or Destruction. Upon request, each Party shall promptly return or destroy the other Party’s Confidential Information and certify such destruction if requested.' },
    { kind: 'p', text: '7. Remedies. Each Party acknowledges that a breach may cause irreparable harm for which monetary damages may be inadequate, and that the non-breaching Party shall be entitled to seek injunctive relief in addition to any other remedies.' },
    { kind: 'p', text: `8. Governing Law. This Agreement is governed by the laws of the ${blank(f.governingLaw)}, without regard to conflict-of-laws principles.` },
    { kind: 'p', text: '9. Entire Agreement. This Agreement is the entire agreement of the Parties with respect to its subject matter and may only be amended in a writing signed by both Parties.' },
    { kind: 'p', text: 'IN WITNESS WHEREOF, the Parties have executed this Agreement as of the Effective Date.' },
    { kind: 'sig', text: `${blank(f.partyA)}\n\nSignature: _________________________\nName: _________________________\nDate: _________________________` },
    { kind: 'sig', text: `${blank(f.partyB)}\n\nSignature: _________________________\nName: _________________________\nDate: _________________________` },
  ];
}

function loiDoc(f: LoiFields): Block[] {
  return [
    { kind: 'title', text: 'LETTER OF INTENT' },
    { kind: 'p', text: fmtDate(f.date) },
    { kind: 'p', text: `${blank(f.seller)}` },
    { kind: 'p', text: `Re: Proposed Purchase of ${blank(f.propertyAddress)} (the “Property”)` },
    { kind: 'p', text: `Dear ${blank(f.seller)}:` },
    { kind: 'p', text: `This letter of intent sets out the principal terms on which ${blank(f.buyer)} (“Buyer”) proposes to purchase the Property from ${blank(f.seller)} (“Seller”).` },
    { kind: 'p', text: `1. Purchase Price. $${blank(f.price)}.` },
    { kind: 'p', text: `2. Earnest Money. $${blank(f.earnestMoney)}, to be deposited in escrow upon execution of a purchase agreement.` },
    { kind: 'p', text: `3. Due Diligence. Buyer shall have ${blank(f.dueDiligenceDays)} days from execution of a purchase agreement to complete its due diligence, including title, survey, environmental, zoning and financial review.` },
    { kind: 'p', text: `4. Closing. Closing shall occur on or before ${fmtDate(f.closingDate)}.` },
    { kind: 'p', text: '5. Contingencies. This proposal is contingent on Buyer’s satisfactory completion of due diligence and on Seller delivering clear, marketable title.' },
    { kind: 'p', text: `6. Expiration. This letter of intent expires on ${fmtDate(f.expirationDate)} unless accepted by Seller in writing before then.` },
    { kind: 'p', text: 'Except for the confidentiality of the discussions, this letter of intent is non-binding and is intended only as a basis for negotiating a definitive purchase agreement. Neither Party shall have any obligation to the other unless and until a definitive agreement is signed.' },
    { kind: 'p', text: 'Sincerely,' },
    { kind: 'sig', text: `${blank(f.buyer)}\n\nSignature: _________________________\nDate: _________________________` },
    { kind: 'p', text: 'Accepted and agreed:' },
    { kind: 'sig', text: `${blank(f.seller)}\n\nSignature: _________________________\nDate: _________________________` },
  ];
}

function Field({ label, value, onChange, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) {
  return (
    <label className="pt-form-field">
      <span>{label}</span>
      <input type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** Documents — NDA, a simple LOI, and the four Hanini master-template LOIs. Fill in the fields (contact from Zoho CRM), preview, print or copy. */
export default function FormsView({ onBack }: { onBack: () => void }) {
  const [doc, setDoc] = useState<DocKind | null>(null);
  const [copied, setCopied] = useState(false);
  const [nda, setNda] = useState<NdaFields>({ partyA: '', partyB: '', project: '', purpose: '', effectiveDate: today(), termYears: '2', governingLaw: 'State of New Jersey' });
  const [loi, setLoi] = useState<LoiFields>({ date: today(), buyer: '', seller: '', propertyAddress: '', price: '', earnestMoney: '', dueDiligenceDays: '30', closingDate: '', expirationDate: '' });
  const [lois, setLois] = useState<Record<LoiKind, LoiValues>>(() => ({ psa: initialValues('psa'), jv: initialValues('jv'), lease: initialValues('lease'), dev: initialValues('dev') }));

  const blocks: Block[] = useMemo(() => {
    if (doc === 'nda') return ndaDoc(nda);
    if (doc === 'loi') return loiDoc(loi);
    return [];
  }, [doc, nda, loi]);

  const plainText = useMemo(() => (isLoiKind(doc) ? loiPlainText(doc, lois[doc]) : blocks.map((b) => b.text).join('\n\n')), [blocks, doc, lois]);

  const printDoc = () => window.print();
  const copyDoc = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { setCopied(false); }
  };

  return (
    <div className="pt-subpage">
      <button type="button" className="pt-back" onClick={onBack}>← Dashboard</button>
      <h2 className="pt-subpage-title">Documents</h2>
      <p className="pt-subpage-note">Pick a document, fill in the details, and print it or copy the text. These are starting templates — have counsel review them before use.</p>
      <div className="pt-form-cards">
        <button type="button" className={'pt-form-card' + (doc === 'nda' ? ' pt-form-card-on' : '')} onClick={() => setDoc('nda')}>
          <span className="pt-form-card-title">NDA</span>
          <span className="pt-form-card-sub">Mutual non-disclosure agreement</span>
        </button>
        <button type="button" className={'pt-form-card' + (doc === 'loi' ? ' pt-form-card-on' : '')} onClick={() => setDoc('loi')}>
          <span className="pt-form-card-title">LOI</span>
          <span className="pt-form-card-sub">Letter of intent to purchase</span>
        </button>
        {LOI_KINDS.map((k) => (
          <button key={k} type="button" className={'pt-form-card' + (doc === k ? ' pt-form-card-on' : '')} onClick={() => setDoc(k)}>
            <span className="pt-form-card-title">{LOI_SPECS[k].card}</span>
            <span className="pt-form-card-sub">{LOI_SPECS[k].cardSub}</span>
          </button>
        ))}
      </div>
      {doc === 'nda' && (
        <div className="pt-form-body pt-form-split">
          <div className="pt-form-left">
          <div className="pt-form-fields">
            <Field label="First party" value={nda.partyA} onChange={(v) => setNda({ ...nda, partyA: v })} placeholder="e.g. Hanini Group" />
            <Field label="Second party" value={nda.partyB} onChange={(v) => setNda({ ...nda, partyB: v })} placeholder="e.g. Acme Capital" />
            <Field label="Property / project" value={nda.project} onChange={(v) => setNda({ ...nda, project: v })} placeholder="e.g. 744 Broad Street, Newark" />
            <Field label="Purpose" value={nda.purpose} onChange={(v) => setNda({ ...nda, purpose: v })} placeholder="e.g. evaluating a potential investment" />
            <Field label="Effective date" type="date" value={nda.effectiveDate} onChange={(v) => setNda({ ...nda, effectiveDate: v })} />
            <Field label="Term (years)" type="number" value={nda.termYears} onChange={(v) => setNda({ ...nda, termYears: v })} />
            <Field label="Governing law" value={nda.governingLaw} onChange={(v) => setNda({ ...nda, governingLaw: v })} />
          </div>
          <div className="pt-form-actions">
            <button type="button" className="pt-acc-save" onClick={printDoc}>Print / Save as PDF</button>
            <button type="button" className="pt-acc-save" onClick={copyDoc}>{copied ? 'Copied' : 'Copy text'}</button>
          </div>
          </div>
          <div className="pt-form-right">
          <div className="pt-doc" id="form-doc">
            {blocks.map((b, i) => (
              <p key={i} className={b.kind === 'title' ? 'pt-doc-title' : b.kind === 'sig' ? 'pt-doc-sig' : ''}>{b.text}</p>
            ))}
          </div>
          </div>
        </div>
      )}
      {doc === 'loi' && (
        <div className="pt-form-body pt-form-split">
          <div className="pt-form-left">
          <div className="pt-form-fields">
            <Field label="Date" type="date" value={loi.date} onChange={(v) => setLoi({ ...loi, date: v })} />
            <Field label="Buyer" value={loi.buyer} onChange={(v) => setLoi({ ...loi, buyer: v })} placeholder="e.g. Hanini Group" />
            <Field label="Seller" value={loi.seller} onChange={(v) => setLoi({ ...loi, seller: v })} placeholder="e.g. ABC Holdings LLC" />
            <Field label="Property address" value={loi.propertyAddress} onChange={(v) => setLoi({ ...loi, propertyAddress: v })} placeholder="e.g. 744 Broad Street, Newark, NJ" />
            <Field label="Purchase price ($)" value={loi.price} onChange={(v) => setLoi({ ...loi, price: v })} placeholder="e.g. 25,000,000" />
            <Field label="Earnest money ($)" value={loi.earnestMoney} onChange={(v) => setLoi({ ...loi, earnestMoney: v })} placeholder="e.g. 250,000" />
            <Field label="Due diligence (days)" type="number" value={loi.dueDiligenceDays} onChange={(v) => setLoi({ ...loi, dueDiligenceDays: v })} />
            <Field label="Closing date" type="date" value={loi.closingDate} onChange={(v) => setLoi({ ...loi, closingDate: v })} />
            <Field label="Expiration date" type="date" value={loi.expirationDate} onChange={(v) => setLoi({ ...loi, expirationDate: v })} />
          </div>
          <div className="pt-form-actions">
            <button type="button" className="pt-acc-save" onClick={printDoc}>Print / Save as PDF</button>
            <button type="button" className="pt-acc-save" onClick={copyDoc}>{copied ? 'Copied' : 'Copy text'}</button>
          </div>
          </div>
          <div className="pt-form-right">
          <div className="pt-doc" id="form-doc">
            {blocks.map((b, i) => (
              <p key={i} className={b.kind === 'title' ? 'pt-doc-title' : b.kind === 'sig' ? 'pt-doc-sig' : ''}>{b.text}</p>
            ))}
          </div>
          </div>
        </div>
      )}
      {isLoiKind(doc) && (
        <LoiForm
          kind={doc}
          values={lois[doc]}
          onChange={(v) => setLois((all) => ({ ...all, [doc]: v }))}
          onPrint={printDoc}
          onCopy={copyDoc}
          copied={copied}
        />
      )}
    </div>
  );
}

/** Zoho CRM type-ahead: matches show as you type (after a short pause); pick one to fill the addressee fields. */
function CrmFill({ onUse }: { onUse: (c: CrmContactRow) => void }) {
  const [text, setText] = useState('');
  const [q, setQ] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const v = text.trim();
    if (!v) { setQ(null); return; }
    if (!RULES.crmq.test(v)) { setQ(null); return; }
    const t = setTimeout(() => setQ(v), 300);
    return () => clearTimeout(t);
  }, [text]);
  const s = useCrmContacts(q);
  const pick = (c: CrmContactRow) => { onUse(c); setOpen(false); setQ(null); setText(''); setMsg('Filled from ' + c.name + '.'); };
  const typed = text.trim();
  const tooShort = typed.length > 0 && !RULES.crmq.test(typed);
  return (
    <div className="pt-loi-crm">
      <span className="pt-loi-crm-label">Contact from Zoho CRM</span>
      <div className="pt-crm-search">
        <input
          type="search"
          value={text}
          placeholder="Start typing a name, company or email"
          autoComplete="off"
          onChange={(e) => { setText(e.target.value); setOpen(true); setMsg(''); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && q && s.status === 'ok' && s.data.length) { e.preventDefault(); pick(s.data[0]); }
          }}
        />
        {open && typed && (
          <div className="pt-crm-drop">
            {tooShort && <div className="pt-empty">Keep typing (2+ letters; letters, numbers, spaces, . @ - only).</div>}
            {!tooShort && (q !== typed || s.status === 'loading') && <div className="pt-empty">Searching Zoho CRM…</div>}
            {!tooShort && q === typed && s.status === 'error' && <div className="pt-empty">Zoho CRM search failed: {s.message || 'unknown error'}</div>}
            {!tooShort && q === typed && s.status === 'ok' && (!s.data.length ? <div className="pt-empty">No Zoho CRM contacts match “{q}”.</div> : (
              s.data.map((c) => (
                <button key={c.id} type="button" className="pt-crm-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
                  <span className="pt-person-name">{c.name}</span>
                  <span className="pt-meet-sum">{[c.title, c.company, c.email, [c.street, c.cityStateZip].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</span>
                </button>
              ))
            ))}
          </div>
        )}
      </div>
      {msg && <div className="pt-empty">{msg}</div>}
    </div>
  );
}

/** One of the four master-template LOIs: fields, CRM fill, and the letter preview that prints. */
function LoiForm({ kind, values, onChange, onPrint, onCopy, copied }: { kind: LoiKind; values: LoiValues; onChange: (v: LoiValues) => void; onPrint: () => void; onCopy: () => void; copied: boolean }) {
  const spec = LOI_SPECS[kind];
  const fields = allFields(kind);
  const set = (k: string, v: string) => onChange({ ...values, [k]: v });
  const useContact = (c: CrmContactRow) => onChange({
    ...values,
    contactName: c.name || values.contactName,
    contactTitle: c.title || values.contactTitle,
    company: c.company || values.company,
    email: c.email || values.email,
    street: c.street || values.street,
    cityStateZip: c.cityStateZip || values.cityStateZip,
  });
  const b = (k: string) => val(values, k) || '__________';
  const to = [val(values, 'contactName') && `${val(values, 'contactName')}${val(values, 'contactTitle') ? ', ' + val(values, 'contactTitle') : ''}`, b('company'), val(values, 'street'), val(values, 'cityStateZip'), val(values, 'email')].filter(Boolean);
  return (
    <div className="pt-form-body pt-form-split">
      <div className="pt-form-left">
      <CrmFill onUse={useContact} />
      <div className="pt-form-fields">
        {fields.map((f) => f.type === 'select' ? (
          <label key={f.key} className="pt-form-field">
            <span>{f.label}</span>
            <select value={values[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}>
              {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </label>
        ) : (
          <Field key={f.key} label={f.label + (f.crm ? ' (CRM)' : '')} type={f.type === 'date' ? 'date' : 'text'} value={values[f.key] || ''} placeholder={f.placeholder} onChange={(v) => set(f.key, v)} />
        ))}
      </div>
      <div className="pt-form-actions">
        <button type="button" className="pt-acc-save" onClick={onPrint}>Print / Save as PDF</button>
        <button type="button" className="pt-acc-save" onClick={onCopy}>{copied ? 'Copied' : 'Copy text'}</button>
      </div>
      </div>
      <div className="pt-form-right">
      <div className="pt-doc pt-loi" id="form-doc">
        <div className="pt-loi-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hanini-wordmark.png" alt="hanini" className="pt-loi-logo" />
          <div className="pt-loi-addr">Hanini Group &nbsp;|&nbsp; 87 Halsey Street, Newark, New Jersey 07102</div>
        </div>
        <p>{fmtLoiDate(val(values, 'date'))}</p>
        <p><strong>VIA EMAIL</strong>{'\n'}{to.join('\n')}</p>
        <p><strong>Re: {spec.re(values)}</strong></p>
        <p>Dear {val(values, 'contactName') || '__________'}:</p>
        <p>{spec.intro(values)}</p>
        <h3 className="pt-loi-h">Proposed Terms</h3>
        <table className="pt-loi-terms">
          <tbody>
            {spec.terms(values).map(([k, t], i) => (
              <tr key={k}><th>{i + 1}. {k}</th><td>{t}</td></tr>
            ))}
          </tbody>
        </table>
        <p><strong>Non-Binding.</strong> {spec.nonBinding(values)}</p>
        <p><strong>Expiration.</strong> This letter expires at 5:00 p.m. Eastern Time on {fmtLoiDate(val(values, 'expires'))} unless {spec.theirRole} signs and returns a copy before then.</p>
        <p>We look forward to working with you.</p>
        <p>Sincerely,</p>
        <div className="pt-loi-sigs">
          <div>
            <strong>{spec.ourRole.toUpperCase()}</strong>{'\n'}{b('ourEntity')}{'\n\n\n'}By: ______________________________{'\n'}Name: {b('signerName')}{'\n'}Title: {b('signerTitle')}{'\n'}Date: ____________________
          </div>
          <div>
            <strong>AGREED AND ACCEPTED: {spec.theirRole.toUpperCase()}</strong>{'\n'}{b('company')}{'\n\n\n'}By: ______________________________{'\n'}Name: {b('contactName')}{'\n'}Title: {b('contactTitle')}{'\n'}Date: ____________________
          </div>
        </div>
        <div className="pt-loi-foot">Confidential. For the intended recipient only.</div>
      </div>
      </div>
    </div>
  );
}
