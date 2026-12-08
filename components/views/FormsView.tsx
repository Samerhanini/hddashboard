'use client';

import { formDocHtml } from './docHtml';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAfSpend, useCrmContacts, useProjects } from '@/lib/hooks';
import type { AppfolioSpendRow, CrmContactRow, ProjectRow } from '@/lib/types';
import { RULES } from '@/lib/validate';
import { useDashboard } from '../DashboardContext';
import { BRANDS, DEFAULT_BRAND, brandById, brandVars, type Brand, type BrandId } from './brands';
import { NDA_FILL_FIELDS, fillFromText, loiFillFields, type FillField } from './pasteFill';
import { FORM_SECTIONS, LOI_SPECS, allFields, fieldsBySection, fmtDate as fmtLoiDate, initialValues, loiPeopleFields, loiPlainText, val, type FieldDef, type LoiKind, type LoiValues } from './loiTemplates';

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

/** One party to a legal document: the company, its contact, its address and who signs for it. */
export type PartyRole = '' | 'Buyer' | 'Seller' | 'Landlord' | 'Tenant' | 'Broker' | 'Escrow agent' | 'Partner';
export const PARTY_ROLES: Exclude<PartyRole, ''>[] = ['Buyer', 'Seller', 'Landlord', 'Tenant', 'Broker', 'Escrow agent', 'Partner'];
/** A party's title within its role (e.g. a Partner who is the GP). Metadata only — it never changes the letter wording. */
export type RoleTitle = '' | 'GP' | 'LP' | 'Managing Partner' | 'Partner 1' | 'Partner 2' | 'Partner 3';
export const PARTY_ROLE_TITLES: Exclude<RoleTitle, ''>[] = ['GP', 'LP', 'Managing Partner', 'Partner 1', 'Partner 2', 'Partner 3'];
type Party = { id: string; role: PartyRole; roleTitle: RoleTitle; contactName: string; company: string; street: string; cityStateZip: string; email: string; signer: string; signerTitle: string };
type NdaFields = { parties: Party[]; project: string; purpose: string; effectiveDate: string; termYears: string; governingLaw: string };

let partySeq = 0;
const newPartyId = () => `party-${++partySeq}`;
const haniniParty = (role: PartyRole = ''): Party => ({ id: 'party-hanini', role, roleTitle: '', contactName: 'Samer Hanini', company: 'Hanini Group', street: '87 Halsey Street', cityStateZip: 'Newark, NJ 07102', email: '', signer: 'Samer Hanini', signerTitle: 'Managing Member' });
const emptyParty = (role: PartyRole = ''): Party => ({ id: newPartyId(), role, roleTitle: '', contactName: '', company: '', street: '', cityStateZip: '', email: '', signer: '', signerTitle: '' });

const partyName = (p: Party) => p.contactName.trim() || p.company.trim() || '';

function joinNames(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function ndaDoc(f: NdaFields): Block[] {
  const term = blank(f.termYears);
  const names = f.parties.map((p) => blank(p.company));
  const all = f.parties.length > 2 ? 'all' : 'both';
  return [
    { kind: 'p', text: `This Mutual Non-Disclosure Agreement (this “Agreement”) is entered into as of ${fmtDate(f.effectiveDate)} (the “Effective Date”), by and between ${joinNames(names)} (each a “Party” and collectively the “Parties”), in connection with ${blank(f.purpose)} relating to ${blank(f.project)} (the “Purpose”).` },
    { kind: 'p', text: '1. Confidential Information. “Confidential Information” means all non-public information disclosed by one Party to the other, whether orally, visually, in writing or electronically, that is designated as confidential or that reasonably should be understood to be confidential given the nature of the information and the circumstances of disclosure. It includes, without limitation, financial information, business and development plans, pricing, tenant information, and the existence and terms of the Parties’ discussions.' },
    { kind: 'p', text: '2. Obligations. Each Party shall (a) hold the other Party’s Confidential Information in strict confidence, (b) not disclose it to any person except its employees, advisors and representatives who need to know it for the Purpose and who are bound by confidentiality obligations at least as protective as those in this Agreement, and (c) use it solely for the Purpose.' },
    { kind: 'p', text: '3. Exclusions. Confidential Information does not include information that (a) is or becomes generally available to the public through no breach of this Agreement, (b) was already known to the receiving Party without a duty of confidentiality, (c) is received from a third party without a duty of confidentiality, or (d) is independently developed without use of the other Party’s Confidential Information.' },
    { kind: 'p', text: '4. No License; No Obligation. Nothing in this Agreement grants any license or right in any Confidential Information, nor obligates either Party to enter into any transaction.' },
    { kind: 'p', text: `5. Term. This Agreement applies to Confidential Information disclosed during the ${term}-year period following the Effective Date, and each Party’s obligations under Section 2 survive for ${term} years after the last disclosure.` },
    { kind: 'p', text: '6. Return or Destruction. Upon request, each Party shall promptly return or destroy the other Party’s Confidential Information and certify such destruction if requested.' },
    { kind: 'p', text: '7. Remedies. Each Party acknowledges that a breach may cause irreparable harm for which monetary damages may be inadequate, and that the non-breaching Party shall be entitled to seek injunctive relief in addition to any other remedies.' },
    { kind: 'p', text: `8. Governing Law. This Agreement is governed by the laws of the ${blank(f.governingLaw)}, without regard to conflict-of-laws principles.` },
    { kind: 'p', text: `9. Entire Agreement. This Agreement is the entire agreement of the Parties with respect to its subject matter and may only be amended in a writing signed by ${all} Parties.` },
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

/** The letterhead at the top of the preview: the chosen brand's logo, name and office address. */
function Letterhead({ brand }: { brand: Brand }) {
  return (
    <div className="pt-loi-head">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={brand.logo} alt={brand.name} className="pt-loi-logo" style={{ height: brand.logoHeight, marginBottom: brand.tagline ? 4 : 18 }} />
      {brand.tagline && <div className="pt-loi-tagline">{brand.tagline}</div>}
      <div className="pt-loi-addr">{brand.name} &nbsp;|&nbsp; 87 Halsey Street, Newark, New Jersey 07102</div>
    </div>
  );
}

/** Tier 6 (Dec 5, 2026): brand theme buttons as T1-style 48px squares —
 * the brand's initials in its accent color, full name on hover. */
function BrandPicker({ value, onChange }: { value: BrandId; onChange: (id: BrandId) => void }) {
  return (
    <div className="pt-brands">
      <p className="pt-brands-h">Brand theme</p>
      <div className="pt-brands-row" role="radiogroup" aria-label="Brand theme">
        {BRANDS.map((b) => (
          <button
            key={b.id}
            type="button"
            role="radio"
            aria-checked={value === b.id}
            aria-label={b.name}
            title={b.name}
            className={'pt-square' + (value === b.id ? ' pt-square-on' : '')}
            style={{ '--sq': b.accent } as Record<string, string>}
            onClick={() => onChange(b.id)}
          >
            {b.short}
          </button>
        ))}
      </div>
    </div>
  );
}

const BRAND_KEY = 'forms.brand';

/** Paste an email, term sheet or notes; fills the fields it can recognize and says which. */
function PasteFill({ fields, onFill }: { fields: FillField[]; onFill: (values: Record<string, string>) => void }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const run = () => {
    const { values, filled } = fillFromText(text, fields);
    if (!filled.length) { setNote('Nothing recognized. Try lines like “Purchase price: $12,500,000”.'); return; }
    onFill(values);
    const names = filled.map((k) => fields.find((f) => f.key === k)?.label || k);
    setNote(`Filled ${filled.length} field${filled.length === 1 ? '' : 's'}: ${names.join(', ')}. Check them before you print.`);
  };
  return (
    <section className="pt-fsec pt-paste">
      <h4 className="pt-fsec-h">Fill from text</h4>
      <textarea rows={4} value={text} placeholder="Paste deal terms from an email or notes, e.g. “Seller: ABC Holdings LLC, purchase price $12.5M, 60 days due diligence”" onChange={(e) => { setText(e.target.value); setNote(''); }} />
      <div className="pt-paste-actions">
        <button type="button" className="pt-acc-save" disabled={!text.trim()} onClick={run}>Fill the form</button>
        {text && <button type="button" className="pt-paste-clear" onClick={() => { setText(''); setNote(''); }}>Clear</button>}
      </div>
      {note && <p className="pt-paste-note">{note}</p>}
    </section>
  );
}

/** One numbered input group (Parties, Financials, Terms) in the left column. */
function FormGroup({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="pt-fsec">
      <h4 className="pt-fsec-h"><span className="pt-fsec-n">{n}</span>{title}</h4>
      {children}
    </section>
  );
}

/** Every party's company (or contact name) — the parties a saved document is filed under. */
const partiesOf = (parties: Party[]): string => parties.map((p) => p.company.trim() || p.contactName.trim()).filter(Boolean).join('; ');

type SaveState =
  | { status: 'idle' }
  | { status: 'needs-filing' }
  | { status: 'saving' }
  | { status: 'saved'; docUrl: string; pdfUrl: string; sheetWarning: boolean; savedIn: string; folderUrl: string; driveSignIn: boolean }
  | { status: 'error'; message: string };

/** Save this filled-in document to Google Drive (Google Doc + PDF) via /api/legal-saved.
 * Needs a filing key — Project Name or Property address — or it asks for one first. */
type DocField = { key: string; label: string; value: string };

/** Each party's names as connected fields (party1.company, party2.contactName, …). */
function partyFields(parties: Party[]): DocField[] {
  const out: DocField[] = [];
  parties.forEach((p, i) => {
    const n = i + 1;
    out.push(
      { key: `party${n}.company`, label: `Party ${n} company`, value: p.company.trim() },
      { key: `party${n}.contactName`, label: `Party ${n} contact`, value: p.contactName.trim() },
      { key: `party${n}.signer`, label: `Party ${n} signer`, value: p.signer.trim() },
      { key: `party${n}.signerTitle`, label: `Party ${n} signer title`, value: p.signerTitle.trim() },
    );
  });
  return out;
}

/** An LOI's form values as they appear in the letter (dates formatted), for connected fields. */
function loiDocFields(kind: LoiKind, values: LoiValues, parties: Party[]): DocField[] {
  const own = allFields(kind).map((f) => ({ key: f.key, label: f.label, value: f.type === 'date' ? fmtLoiDate(val(values, f.key)) : val(values, f.key) }));
  return [...own, ...partyFields(parties)].filter((f) => f.value && !/^_+$/.test(f.value));
}

/** The NDA's form values as they appear in the agreement. */
function ndaDocFields(f: NdaFields): DocField[] {
  return [
    { key: 'project', label: 'Property / project', value: f.project.trim() },
    { key: 'purpose', label: 'Purpose', value: f.purpose.trim() },
    { key: 'effectiveDate', label: 'Effective date', value: f.effectiveDate.trim() ? fmtDate(f.effectiveDate) : '' },
    { key: 'termYears', label: 'Term (years)', value: f.termYears.trim() },
    { key: 'governingLaw', label: 'Governing law', value: f.governingLaw.trim() },
    ...partyFields(f.parties),
  ].filter((x) => x.value && !/^_+$/.test(x.value));
}

function SaveToDriveButton({ kind, title, projectName, property, plainText, parties, fields }: {
  kind: DocKind; title: string; projectName: string; property: string; plainText: string; parties: string; fields: DocField[];
}) {
  const [state, setState] = useState<SaveState>({ status: 'idle' });
  const save = async () => {
    if (!projectName.trim() && !property.trim()) { setState({ status: 'needs-filing' }); return; }
    setState({ status: 'saving' });
    try {
      const res = await fetch('/api/legal-saved', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, title, projectName, property, plainText, parties, html: formDocHtml(title), fields }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg = typeof body.message === 'string' && body.message ? body.message : typeof body.error === 'string' ? body.error : `Save failed (${res.status}).`;
        throw new Error(msg);
      }
      const row = body.row as { docUrl?: string; pdfUrl?: string } | undefined;
      setState({
        status: 'saved', docUrl: row?.docUrl || '', pdfUrl: row?.pdfUrl || '', sheetWarning: body.sheetWarning === true,
        savedIn: typeof body.savedIn === 'string' ? body.savedIn : '', folderUrl: typeof body.folderUrl === 'string' ? body.folderUrl : '',
        driveSignIn: body.driveSignIn === true,
      });
    } catch (err) {
      setState({ status: 'error', message: err instanceof Error ? err.message : 'Save failed.' });
    }
  };
  return (
    <>
      <button type="button" className="pt-acc-save" onClick={() => void save()} disabled={state.status === 'saving'}>
        {state.status === 'saving' ? 'Saving to Property / Project…' : 'Save to Property / Project'}
      </button>
      {state.status === 'needs-filing' && (
        <p className="pt-paste-note" style={{ flexBasis: '100%' }}>Fill in Project Name or Property address first — the save needs somewhere to file it.</p>
      )}
      {state.status === 'error' && (
        <p className="pt-paste-note" style={{ flexBasis: '100%' }}>{state.message}</p>
      )}
      {state.status === 'saved' && (
        <p className="pt-paste-note" style={{ flexBasis: '100%' }}>
          Saved to Drive: {state.docUrl ? <a href={state.docUrl} target="_blank" rel="noreferrer">Google Doc</a> : '—'}
          {state.docUrl && state.pdfUrl ? ' · ' : ''}
          {state.pdfUrl ? <a href={state.pdfUrl} target="_blank" rel="noreferrer">PDF</a> : '—'}
          {state.savedIn ? <> in {state.folderUrl ? <a href={state.folderUrl} target="_blank" rel="noreferrer">{state.savedIn}</a> : state.savedIn}</> : ''}
          {state.driveSignIn && state.savedIn.startsWith('Hanini Hub') ? ' — sign out and back in once to let the dashboard save into the project’s own folder as you.' : ''}
          {state.sheetWarning ? ' (The Drive files are saved, but the sheet index didn’t update — the links above still work.)' : ''}
        </p>
      )}
    </>
  );
}

/** Documents — NDA, a simple LOI, and the four Hanini master-template LOIs. Fill in the fields (contact from Zoho CRM), preview, print or copy. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function FormsView(_props: { onBack?: () => void }) {
  const [doc, setDoc] = useState<DocKind | null>(null);
  const [copied, setCopied] = useState(false);
  const [brandId, setBrandId] = useState<BrandId>(DEFAULT_BRAND);
  useEffect(() => {
    try { const saved = window.localStorage.getItem(BRAND_KEY); if (saved) setBrandId(brandById(saved).id); } catch { /* storage unavailable */ }
  }, []);
  const pickBrand = (id: BrandId) => {
    setBrandId(id);
    try { window.localStorage.setItem(BRAND_KEY, id); } catch { /* storage unavailable */ }
  };
  const brand = brandById(brandId);

  // A document requested from a project Documents tab opens its form, then the request clears.
  const { legalDocRequest, requestLegalDoc } = useDashboard();
  useEffect(() => {
    if (legalDocRequest) {
      setDoc(legalDocRequest);
      requestLegalDoc(null);
    }
  }, [legalDocRequest, requestLegalDoc]);
  const DOC_IDS: DocKind[] = ['nda', 'psa', 'jv', 'lease', 'dev'];
  const [nda, setNda] = useState<NdaFields>({ parties: [haniniParty(), emptyParty()], project: '', purpose: '', effectiveDate: today(), termYears: '2', governingLaw: 'State of New Jersey' });
  const [lois, setLois] = useState<Record<LoiKind, LoiValues>>(() => ({ psa: initialValues('psa'), jv: initialValues('jv'), lease: initialValues('lease'), dev: initialValues('dev') }));
  // Each LOI has the same parties list as the NDA: parties[0] is Hanini, the rest are the other side.
  const [loiParties, setLoiParties] = useState<Record<LoiKind, Party[]>>(() => ({
    psa: [haniniParty('Buyer'), emptyParty('Seller')],
    jv: [haniniParty(), emptyParty()],
    lease: [haniniParty('Landlord'), emptyParty('Tenant')],
    dev: [haniniParty(), emptyParty()],
  }));

  const blocks: Block[] = useMemo(() => {
    if (doc === 'nda') return ndaDoc(nda);
    return [];
  }, [doc, nda]);

  const plainText = useMemo(() => (isLoiKind(doc) ? loiPlainText(doc, loiFlat(lois[doc], loiParties[doc]), loiParties[doc], brand.name) : ndaPlainText(nda, blocks)), [blocks, doc, lois, loiParties, brand.name]);

  const printDoc = () => window.print();
  const copyDoc = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { setCopied(false); }
  };

  return (
    <div className="pt-subpage" style={brandVars(brand)}>
      <div className="pt-form-cards">
        {DOC_IDS.map((id) => {
          const title = id === 'nda' ? 'NDA' : LOI_SPECS[id].card;
          const sub = id === 'nda' ? 'Mutual non-disclosure agreement' : LOI_SPECS[id].cardSub;
          return (
            <button key={id} type="button" className={'pt-form-card' + (doc === id ? ' pt-form-card-on' : '')} onClick={() => setDoc(id)}>
              <span className="pt-form-card-title">{title}</span>
              <span className="pt-form-card-sub">{sub}</span>
            </button>
          );
        })}
      </div>
      <BrandPicker value={brandId} onChange={pickBrand} />
      {doc === 'nda' && (
        <NdaForm brand={brand} values={nda} onChange={setNda} blocks={blocks} plainText={plainText} onPrint={printDoc} onCopy={copyDoc} copied={copied} />
      )}
      {isLoiKind(doc) && (
        <LoiForm
          brand={brand}
          kind={doc}
          values={lois[doc]}
          plainText={plainText}
          onChange={(v) => setLois((all) => ({ ...all, [doc]: v }))}
          parties={loiParties[doc]}
          onPartiesChange={(ps) => setLoiParties((all) => ({ ...all, [doc]: ps }))}
          onPrint={printDoc}
          onCopy={copyDoc}
          copied={copied}
        />
      )}
    </div>
  );
}

/** The letter reads its people from the parties list; fold them into the flat values the LOI specs take. parties[0] is Hanini, the rest are the other side. */
function loiFlat(values: LoiValues, parties: Party[]): LoiValues {
  const ours = parties[0];
  const theirs = parties.slice(1);
  return {
    ...values,
    ourEntity: ours?.company || '',
    signerName: ours?.signer || '',
    signerTitle: ours?.signerTitle || '',
    contactName: joinNames(theirs.map((p) => p.contactName.trim()).filter(Boolean)),
    contactTitle: parties[1]?.signerTitle || '',
    company: joinNames(theirs.map((p) => p.company.trim()).filter(Boolean)),
    street: parties[1]?.street || '',
    cityStateZip: parties[1]?.cityStateZip || '',
    email: parties[1]?.email || '',
  };
}

function ndaPlainText(f: NdaFields, blocks: Block[]): string {
  const sig = (p: Party) => `${blank(p.company)}\n\nBy: _________________________\nName: ${blank(p.signer)}\nTitle: ${blank(p.signerTitle)}${(p.street || p.cityStateZip) ? `\nAddress: ${[p.street, p.cityStateZip].filter(Boolean).join(', ')}` : ''}\nDate: _________________________`;
  return ['MUTUAL NON-DISCLOSURE AGREEMENT', ...blocks.map((b) => b.text), ...f.parties.map(sig)].join('\n\n');
}

/** The NDA on the same Hanini letterhead and layout as the LOI forms: inputs and CRM search on the left, the agreement on the right. */
function NdaForm({ brand, values, onChange, blocks, plainText, onPrint, onCopy, copied }: { brand: Brand; values: NdaFields; onChange: (v: NdaFields) => void; blocks: Block[]; plainText: string; onPrint: () => void; onCopy: () => void; copied: boolean }) {
  const set = (k: 'project' | 'purpose' | 'effectiveDate' | 'termYears' | 'governingLaw') => (v: string) => onChange({ ...values, [k]: v });
  const setParty = (id: string) => (p: Party) => onChange({ ...values, parties: values.parties.map((x) => (x.id === id ? p : x)) });
  // Paste-fill still speaks the old flat keys (partyB/signerB/titleB = the first
  // non-Hanini party, partyA/signerA/titleA = Hanini); translate them onto the parties list.
  const applyPaste = (v: Record<string, string>) => {
    const next = { ...values, parties: values.parties.map((p) => ({ ...p })) };
    const fillParty = (i: number, company?: string, signer?: string, signerTitle?: string) => {
      if (i >= next.parties.length) return;
      const p = next.parties[i];
      if (company !== undefined) p.company = company;
      if (signer !== undefined) p.signer = signer;
      if (signerTitle !== undefined) p.signerTitle = signerTitle;
    };
    fillParty(1, v.partyB, v.signerB, v.titleB);
    fillParty(0, v.partyA, v.signerA, v.titleA);
    for (const k of ['project', 'purpose', 'effectiveDate', 'termYears', 'governingLaw'] as const) if (v[k] !== undefined) next[k] = v[k];
    onChange(next);
  };
  return (
    <div className="pt-form-body pt-form-split">
      <div className="pt-form-left">
        <PasteFill fields={NDA_FILL_FIELDS} onFill={applyPaste} />
        <FormGroup n={1} title="Parties">
          <div className="pt-parties">
            {values.parties.map((p, i) => (
              <PartyCard
                key={p.id}
                n={i + 1}
                party={p}
                onChange={setParty(p.id)}
                onRemove={() => onChange({ ...values, parties: values.parties.filter((x) => x.id !== p.id) })}
                canRemove={values.parties.length > 2}
              />
            ))}
          </div>
          <button type="button" className="pt-acc-save pt-party-add" onClick={() => onChange({ ...values, parties: [...values.parties, emptyParty()] })}>+ Add party</button>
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
          <SaveToDriveButton kind="nda" title="NDA" projectName={values.project} property="" plainText={plainText} parties={partiesOf(values.parties)} fields={ndaDocFields(values)} />
        </div>
      </div>
      <div className="pt-form-right">
        <div className="pt-doc pt-loi" id="form-doc">
          <Letterhead brand={brand} />
          <h3 className="pt-loi-h pt-loi-title">Mutual Non-Disclosure Agreement</h3>
          {blocks.map((b, i) => <p key={i}>{b.text}</p>)}
          <div className="pt-loi-sigs">
            {values.parties.map((p) => (
              <div key={p.id}>
                <strong>{blank(p.company).toUpperCase()}</strong>{'\n\n\n'}By: ______________________________{'\n'}Name: {blank(p.signer)}{'\n'}Title: {blank(p.signerTitle)}{(p.street || p.cityStateZip) ? `\nAddress: ${[p.street, p.cityStateZip].filter(Boolean).join(', ')}` : ''}{'\n'}Date: ____________________
              </div>
            ))}
          </div>
          <div className="pt-loi-foot">Confidential. For the intended recipient only.</div>
        </div>
      </div>
    </div>
  );
}

/** The Property address field is an AppFolio search: type to filter the 40 properties, pick one to fill the address. Typing a non-AppFolio address still works — the dropdown is only a shortcut. */
function PropertySearchField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const af = useAfSpend();
  const q = value.trim().toLowerCase();
  const matches = useMemo(() => {
    if (af.status !== 'ok') return [];
    return af.data.filter((r) => !q || `${r.property} ${r.street} ${r.city}`.toLowerCase().includes(q)).slice(0, 8);
  }, [af, q]);
  const pick = (r: AppfolioSpendRow) => { onChange(`${r.street}, ${r.city}, New Jersey`); setOpen(false); };
  return (
    <div className="pt-form-field pt-form-field-wide">
      <span>{label}<em className="pt-crm-tag">AppFolio</em></span>
      <div className="pt-crm-search">
        <input
          type="search"
          value={value}
          placeholder="Start typing a property name or address"
          autoComplete="off"
          onChange={(e) => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && matches.length) { e.preventDefault(); pick(matches[0]); }
          }}
        />
        {open && (
          <div className="pt-crm-drop">
            {af.status === 'loading' && <div className="pt-empty">Loading AppFolio properties…</div>}
            {af.status === 'error' && <div className="pt-empty">AppFolio properties unavailable — type the address.</div>}
            {af.status === 'ok' && (matches.length === 0 ? <div className="pt-empty">No AppFolio properties match “{value.trim()}”.</div> : (
              matches.map((r) => (
                <button key={r.property_id} type="button" className="pt-crm-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                  <span className="pt-person-name">{r.property}</span>
                  <span className="pt-meet-sum">{r.street}, {r.city}, New Jersey</span>
                </button>
              ))
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The Project Name field is a Zoho Projects search: type to filter the projects, pick one to fill the name. Typing a name that isn't a Zoho project still works — the dropdown is only a shortcut. */
function ProjectSearchField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const pr = useProjects();
  const q = value.trim().toLowerCase();
  const matches = useMemo(() => {
    if (pr.status !== 'ok') return [];
    return pr.data.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 8);
  }, [pr, q]);
  const pick = (p: ProjectRow) => { onChange(p.name); setOpen(false); };
  return (
    <div className="pt-form-field pt-form-field-wide">
      <span>{label}<em className="pt-crm-tag">Zoho</em></span>
      <div className="pt-crm-search">
        <input
          type="search"
          value={value}
          placeholder="Search Zoho projects…"
          autoComplete="off"
          onChange={(e) => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && matches.length) { e.preventDefault(); pick(matches[0]); }
          }}
        />
        {open && (
          <div className="pt-crm-drop">
            {pr.status === 'loading' && <div className="pt-empty">Loading Zoho projects…</div>}
            {pr.status === 'error' && <div className="pt-empty">Zoho projects unavailable — type the name.</div>}
            {pr.status === 'ok' && (matches.length === 0 ? <div className="pt-empty">No Zoho projects match “{value.trim()}”.</div> : (
              matches.map((p) => (
                <button key={p.id} type="button" className="pt-crm-opt" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
                  <span className="pt-person-name">{p.name}</span>
                  <span className="pt-meet-sum">{[p.status, p.group].filter(Boolean).join(' · ') || 'Zoho project'}</span>
                </button>
              ))
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** The party's contact name IS the Zoho CRM search: type to search, pick a match to fill the party. */
function CrmNameField({ value, onChange, onUse }: { value: string; onChange: (v: string) => void; onUse: (c: CrmContactRow) => void }) {
  const [q, setQ] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const v = value.trim();
    if (!v) { setQ(null); return; }
    if (!RULES.crmq.test(v)) { setQ(null); return; }
    const t = setTimeout(() => setQ(v), 300);
    return () => clearTimeout(t);
  }, [value]);
  const s = useCrmContacts(q);
  const pick = (c: CrmContactRow) => { onUse(c); setOpen(false); setQ(null); setMsg('Filled from ' + c.name + '.'); };
  const typed = value.trim();
  const tooShort = typed.length > 0 && !RULES.crmq.test(typed);
  return (
    <div className="pt-form-field">
      <span>Contact name<em className="pt-crm-tag">CRM</em></span>
      <div className="pt-crm-search">
        <input
          type="search"
          value={value}
          placeholder="Start typing a name, company or email"
          autoComplete="off"
          onChange={(e) => { onChange(e.target.value); setOpen(true); setMsg(''); }}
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

/** One party card in the Parties section: role, contact from Zoho CRM, company, address and signer. Collapses to just the name. Five lines: Role / Contact name + Company name / Street + City and state / Email / Signer + Signer title. */
function PartyCard({ n, party, onChange, onRemove, canRemove }: { n: number; party: Party; onChange: (p: Party) => void; onRemove: () => void; canRemove: boolean }) {
  const [open, setOpen] = useState(false);
  const name = partyName(party) || 'Unnamed party';
  const set = (k: Exclude<keyof Omit<Party, 'id'>, 'role'>) => (v: string) => onChange({ ...party, [k]: v });
  const setRole = (v: PartyRole) => onChange({ ...party, role: v });
  const useContact = (c: CrmContactRow) => onChange({
    ...party,
    contactName: c.name || party.contactName,
    company: c.company || party.company,
    street: c.street || party.street,
    cityStateZip: c.cityStateZip || party.cityStateZip,
    email: c.email || party.email,
    signer: party.signer || c.name,
    signerTitle: c.title || party.signerTitle,
  });
  return (
    <div className="pt-party">
      <div className="pt-party-head">
        <button type="button" className="pt-party-toggle" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} Party ${n}: ${name}`} onClick={() => setOpen(!open)}>
          <span className="pt-party-chev" aria-hidden="true">{open ? '▾' : '▸'}</span>
          <span className="pt-party-num">Party {n}</span>
          <span className="pt-party-name">{name}{party.role ? ` · ${party.role}` : ''}</span>
        </button>
        {canRemove && <button type="button" className="pt-party-remove" aria-label={`Remove Party ${n}`} title="Remove this party" onClick={onRemove}>×</button>}
      </div>
      {open && (
        <div className="pt-party-body">
          <div className="pt-form-fields">
            <div className="pt-form-row">
              <label className="pt-form-field pt-party-role">
                <span>Role</span>
                <select value={party.role} onChange={(e) => setRole(e.target.value as PartyRole)}>
                  <option value="">Select a role</option>
                  {PARTY_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <label className="pt-form-field pt-party-role-title">
                <span>Role Title</span>
                <select value={party.roleTitle} onChange={(e) => set('roleTitle')(e.target.value as RoleTitle)}>
                  <option value="">Select a role title</option>
                  {PARTY_ROLE_TITLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            </div>
            <div className="pt-form-row">
              <CrmNameField value={party.contactName} onChange={set('contactName')} onUse={useContact} />
              <Field label="Company name" crm value={party.company} onChange={set('company')} placeholder="e.g. Acme Capital LLC" />
            </div>
            <div className="pt-form-row">
              <Field label="Street address" crm value={party.street} onChange={set('street')} placeholder="e.g. 123 Main Street" />
              <Field label="City, state ZIP" crm value={party.cityStateZip} onChange={set('cityStateZip')} placeholder="e.g. Newark, NJ 07102" />
            </div>
            <div className="pt-form-row">
              <Field label="Email" crm value={party.email} onChange={set('email')} placeholder="e.g. name@company.com" />
            </div>
            <div className="pt-form-row">
              <Field label="Signer" value={party.signer} onChange={set('signer')} placeholder="Who signs for this party" />
              <Field label="Signer title" value={party.signerTitle} onChange={set('signerTitle')} placeholder="e.g. Managing Member" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** One of the four master-template LOIs: fields, the parties list, and the letter preview that prints. */
function LoiForm({ brand, kind, values, plainText, onChange, parties, onPartiesChange, onPrint, onCopy, copied }: { brand: Brand; kind: LoiKind; values: LoiValues; plainText: string; onChange: (v: LoiValues) => void; parties: Party[]; onPartiesChange: (ps: Party[]) => void; onPrint: () => void; onCopy: () => void; copied: boolean }) {
  const spec = LOI_SPECS[kind];
  const flat = useMemo(() => loiFlat(values, parties), [values, parties]);
  const groups = fieldsBySection(kind);
  const fillFields = useMemo(() => loiFillFields([...loiPeopleFields(spec.theirRole, spec.ourRole), ...allFields(kind)], spec.theirRole, spec.ourRole), [kind, spec.theirRole, spec.ourRole]);
  const set = (k: string, v: string) => onChange({ ...values, [k]: v });
  const setParty = (id: string) => (p: Party) => onPartiesChange(parties.map((x) => (x.id === id ? p : x)));
  // Paste-fill still speaks the old flat people keys; translate them onto the parties list.
  const applyPaste = (v: Record<string, string>) => {
    const next = { ...values };
    const nextParties = parties.map((p) => ({ ...p }));
    const ours = nextParties[0];
    const theirs = nextParties[1];
    if (ours) {
      if (v.ourEntity !== undefined) ours.company = v.ourEntity;
      if (v.signerName !== undefined) ours.signer = v.signerName;
      if (v.signerTitle !== undefined) ours.signerTitle = v.signerTitle;
    }
    if (theirs) {
      if (v.contactName !== undefined) theirs.contactName = v.contactName;
      if (v.contactTitle !== undefined) theirs.signerTitle = v.contactTitle;
      if (v.company !== undefined) theirs.company = v.company;
      if (v.street !== undefined) theirs.street = v.street;
      if (v.cityStateZip !== undefined) theirs.cityStateZip = v.cityStateZip;
      if (v.email !== undefined) theirs.email = v.email;
    }
    const PEOPLE_FILL_KEYS = ['ourEntity', 'signerName', 'signerTitle', 'contactName', 'contactTitle', 'company', 'street', 'cityStateZip', 'email'];
    for (const [k, val2] of Object.entries(v)) if (!PEOPLE_FILL_KEYS.includes(k)) next[k] = val2;
    onChange(next);
    onPartiesChange(nextParties);
  };
  const renderField = (f: FieldDef) => f.key === 'property' ? (
    <PropertySearchField key={f.key} label={f.label} value={values[f.key] || ''} onChange={(v) => set(f.key, v)} />
  ) : f.key === 'projectName' ? (
    <ProjectSearchField key={f.key} label={f.label} value={values[f.key] || ''} onChange={(v) => set(f.key, v)} />
  ) : f.type === 'select' ? (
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
  );
  const toText = parties.slice(1).map((p) => [
    p.contactName.trim() && `${p.contactName.trim()}${p.signerTitle.trim() ? ', ' + p.signerTitle.trim() : ''}`,
    p.company.trim(), p.street.trim(), p.cityStateZip.trim(), p.email.trim(),
  ].filter(Boolean).join('\n')).join('\n\n');
  const ours = parties[0];
  return (
    <div className="pt-form-body pt-form-split">
      <div className="pt-form-left">
      <PasteFill fields={fillFields} onFill={applyPaste} />
      <FormGroup n={1} title="Parties">
        <div className="pt-parties">
          {parties.map((p, i) => (
            <PartyCard
              key={p.id}
              n={i + 1}
              party={p}
              onChange={setParty(p.id)}
              onRemove={() => onPartiesChange(parties.filter((x) => x.id !== p.id))}
              canRemove={parties.length > 2}
            />
          ))}
        </div>
        <button type="button" className="pt-acc-save pt-party-add" onClick={() => onPartiesChange([...parties, emptyParty()])}>+ Add party</button>
        {groups.people.length > 0 && (
          <div className="pt-form-fields">
            {groups.people.map((f) => renderField(f))}
          </div>
        )}
      </FormGroup>
      {FORM_SECTIONS.filter((sec) => sec.id !== 'people').map((sec, i) => (
        <FormGroup key={sec.id} n={i + 2} title={sec.title}>
          <div className="pt-form-fields">
            {groups[sec.id].map((f) => renderField(f))}
          </div>
        </FormGroup>
      ))}
      <div className="pt-form-actions">
        <button type="button" className="pt-acc-save" onClick={onPrint}>Print / Save as PDF</button>
        <button type="button" className="pt-acc-save" onClick={onCopy}>{copied ? 'Copied' : 'Copy text'}</button>
        <SaveToDriveButton kind={kind} title={spec.card} projectName={values.projectName || ''} property={values.property || ''} plainText={plainText} parties={partiesOf(parties)} fields={loiDocFields(kind, values, parties)} />
      </div>
      </div>
      <div className="pt-form-right">
      <div className="pt-doc pt-loi" id="form-doc">
        <Letterhead brand={brand} />
        <p>{fmtLoiDate(val(values, 'date'))}</p>
        <p><strong>VIA EMAIL</strong>{'\n'}{toText || '__________'}</p>
        <p><strong>Re: {spec.re(flat)}</strong></p>
        <p>Dear {joinNames(parties.slice(1).map((p) => p.contactName.trim()).filter(Boolean)) || '__________'}:</p>
        <p>{spec.intro(flat)}</p>
        <h3 className="pt-loi-h">Proposed Terms</h3>
        <table className="pt-loi-terms">
          <tbody>
            {spec.terms(flat).map(([k, t], i) => (
              <tr key={k}><th>{i + 1}. {k}</th><td>{t}</td></tr>
            ))}
          </tbody>
        </table>
        <p><strong>Non-Binding.</strong> {spec.nonBinding(flat)}</p>
        <p><strong>Expiration.</strong> This letter expires at 5:00 p.m. Eastern Time on {fmtLoiDate(val(values, 'expires'))} unless {spec.theirRole} signs and returns a copy before then.</p>
        <p>We look forward to working with you.</p>
        <p>Sincerely,</p>
        <div className="pt-loi-sigs">
          <div>
            <strong>{spec.ourRole.toUpperCase()}</strong>{'\n'}{blank(ours?.company || '')}{'\n\n\n'}By: ______________________________{'\n'}Name: {blank(ours?.signer || '')}{'\n'}Title: {blank(ours?.signerTitle || '')}{'\n'}Date: ____________________
          </div>
          {parties.slice(1).map((p) => (
            <div key={p.id}>
              <strong>AGREED AND ACCEPTED: {spec.theirRole.toUpperCase()}</strong>{'\n'}{blank(p.company)}{'\n\n\n'}By: ______________________________{'\n'}Name: {blank(p.contactName)}{'\n'}Title: {blank(p.signerTitle)}{'\n'}Date: ____________________
            </div>
          ))}
        </div>
        <div className="pt-loi-foot">Confidential. For the intended recipient only.</div>
      </div>
      </div>
    </div>
  );
}
