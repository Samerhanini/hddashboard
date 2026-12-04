'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useCrmContacts } from '@/lib/hooks';
import type { CrmContactRow } from '@/lib/types';
import { RULES } from '@/lib/validate';
import { FORM_SECTIONS, LOI_SPECS, fieldsBySection, fmtDate as fmtLoiDate, initialValues, loiPlainText, val, type LoiKind, type LoiValues } from './loiTemplates';

type DocKind = 'nda' | LoiKind;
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

type NdaFields = { partyA: string; signerA: string; titleA: string; partyB: string; signerB: string; titleB: string; project: string; purpose: string; effectiveDate: string; termYears: string; governingLaw: string };

function ndaDoc(f: NdaFields): Block[] {
  const term = blank(f.termYears);
  return [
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
  ];
}

function Field({ label, value, onChange, type = 'text', placeholder, long, wide, crm }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; long?: boolean; wide?: boolean; crm?: boolean }) {
  return (
    <label className={'pt-form-field' + (long || wide ? ' pt-form-field-wide' : '')}>
      <span>{label}{crm && <em className="pt-crm-tag">CRM</em>}</span>
      {long
        ? <textarea rows={3} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        : <input type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

/** One numbered input group (People, Financials, Terms) in the left column. */
function FormGroup({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="pt-fsec">
      <h4 className="pt-fsec-h"><span className="pt-fsec-n">{n}</span>{title}</h4>
      {children}
    </section>
  );
}

/** Documents — NDA, a simple LOI, and the four Hanini master-template LOIs. Fill in the fields (contact from Zoho CRM), preview, print or copy. */
export default function FormsView({ onBack }: { onBack: () => void }) {
  const [doc, setDoc] = useState<DocKind | null>(null);
  const [copied, setCopied] = useState(false);
  const [nda, setNda] = useState<NdaFields>({ partyA: 'Hanini Group', signerA: 'Samer Hanini', titleA: 'Managing Member', partyB: '', signerB: '', titleB: '', project: '', purpose: '', effectiveDate: today(), termYears: '2', governingLaw: 'State of New Jersey' });
  const [lois, setLois] = useState<Record<LoiKind, LoiValues>>(() => ({ psa: initialValues('psa'), jv: initialValues('jv'), lease: initialValues('lease'), dev: initialValues('dev') }));

  const blocks: Block[] = useMemo(() => {
    if (doc === 'nda') return ndaDoc(nda);
    return [];
  }, [doc, nda]);

  const plainText = useMemo(() => (isLoiKind(doc) ? loiPlainText(doc, lois[doc]) : ndaPlainText(nda, blocks)), [blocks, doc, lois]);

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
        {LOI_KINDS.map((k) => (
          <button key={k} type="button" className={'pt-form-card' + (doc === k ? ' pt-form-card-on' : '')} onClick={() => setDoc(k)}>
            <span className="pt-form-card-title">{LOI_SPECS[k].card}</span>
            <span className="pt-form-card-sub">{LOI_SPECS[k].cardSub}</span>
          </button>
        ))}
      </div>
      {doc === 'nda' && (
        <NdaForm values={nda} onChange={setNda} blocks={blocks} onPrint={printDoc} onCopy={copyDoc} copied={copied} />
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

function ndaPlainText(f: NdaFields, blocks: Block[]): string {
  const sig = (party: string, name: string, title: string) => `${blank(party)}\n\nBy: _________________________\nName: ${blank(name)}\nTitle: ${blank(title)}\nDate: _________________________`;
  return ['MUTUAL NON-DISCLOSURE AGREEMENT', ...blocks.map((b) => b.text), sig(f.partyA, f.signerA, f.titleA), sig(f.partyB, f.signerB, f.titleB)].join('\n\n');
}

/** The NDA on the same Hanini letterhead and layout as the LOI forms: inputs and CRM search on the left, the agreement on the right. */
function NdaForm({ values, onChange, blocks, onPrint, onCopy, copied }: { values: NdaFields; onChange: (v: NdaFields) => void; blocks: Block[]; onPrint: () => void; onCopy: () => void; copied: boolean }) {
  const set = (k: keyof NdaFields) => (v: string) => onChange({ ...values, [k]: v });
  const useContact = (c: CrmContactRow) => onChange({
    ...values,
    partyB: c.company || c.name || values.partyB,
    signerB: c.name || values.signerB,
    titleB: c.title || values.titleB,
  });
  return (
    <div className="pt-form-body pt-form-split">
      <div className="pt-form-left">
        <FormGroup n={1} title="People">
          <CrmFill onUse={useContact} />
          <div className="pt-form-fields">
            <Field label="Other party" crm value={values.partyB} onChange={set('partyB')} placeholder="e.g. Acme Capital LLC" wide />
            <Field label="Their signer" crm value={values.signerB} onChange={set('signerB')} />
            <Field label="Their signer's title" crm value={values.titleB} onChange={set('titleB')} />
            <Field label="Hanini entity" value={values.partyA} onChange={set('partyA')} wide />
            <Field label="Hanini signer" value={values.signerA} onChange={set('signerA')} />
            <Field label="Hanini signer's title" value={values.titleA} onChange={set('titleA')} />
          </div>
        </FormGroup>
        <FormGroup n={2} title="Terms">
          <div className="pt-form-fields">
            <Field label="Property / project" value={values.project} onChange={set('project')} placeholder="e.g. 744 Broad Street, Newark" wide />
            <Field label="Purpose" value={values.purpose} onChange={set('purpose')} placeholder="e.g. evaluating a potential investment" wide />
            <Field label="Effective date" type="date" value={values.effectiveDate} onChange={set('effectiveDate')} />
            <Field label="Term (years)" type="number" value={values.termYears} onChange={set('termYears')} />
            <Field label="Governing law" value={values.governingLaw} onChange={set('governingLaw')} wide />
          </div>
        </FormGroup>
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
          <h3 className="pt-loi-h pt-loi-title">Mutual Non-Disclosure Agreement</h3>
          {blocks.map((b, i) => <p key={i}>{b.text}</p>)}
          <div className="pt-loi-sigs">
            <div>
              <strong>{blank(values.partyA).toUpperCase()}</strong>{'\n\n\n'}By: ______________________________{'\n'}Name: {blank(values.signerA)}{'\n'}Title: {blank(values.titleA)}{'\n'}Date: ____________________
            </div>
            <div>
              <strong>{blank(values.partyB).toUpperCase()}</strong>{'\n\n\n'}By: ______________________________{'\n'}Name: {blank(values.signerB)}{'\n'}Title: {blank(values.titleB)}{'\n'}Date: ____________________
            </div>
          </div>
          <div className="pt-loi-foot">Confidential. For the intended recipient only.</div>
        </div>
      </div>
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
  const groups = fieldsBySection(kind);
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
      {FORM_SECTIONS.map((sec, i) => (
        <FormGroup key={sec.id} n={i + 1} title={sec.title}>
          {sec.id === 'people' && <CrmFill onUse={useContact} />}
          <div className="pt-form-fields">
            {groups[sec.id].map((f) => f.type === 'select' ? (
              <label key={f.key} className="pt-form-field">
                <span>{f.label}</span>
                <select value={values[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}>
                  {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </label>
            ) : (
              <Field
                key={f.key}
                label={f.label}
                crm={f.crm}
                type={f.type === 'date' ? 'date' : 'text'}
                value={values[f.key] || ''}
                placeholder={f.placeholder}
                long={(f.initial || '').length > 40}
                wide={(f.placeholder || '').length > 32 || f.key === 'company' || f.key === 'ourEntity' || f.key === 'property'}
                onChange={(v) => set(f.key, v)}
              />
            ))}
          </div>
        </FormGroup>
      ))}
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
