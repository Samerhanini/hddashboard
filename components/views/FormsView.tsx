'use client';

import { useMemo, useState } from 'react';

type DocKind = 'nda' | 'loi' | 'jv';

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
type JvFields = { date: string; partner: string; partnerShort: string; partnerContact: string; partnerAddress: string; haniniEntity: string; haniniAddress: string; propertyAddress: string; blockLots: string; partnerShare: string; shareTiming: string; buyIn: string; constructionCost: string; partnerIsGc: string; feeSplit: string; contingencies: string };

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

function jvDoc(f: JvFields): Block[] {
  const p = blank(f.partnerShort || f.partner);
  const blocks: Block[] = [
    { kind: 'title', text: 'LETTER OF INTENT TO JOINT VENTURE' },
    { kind: 'p', text: fmtDate(f.date) },
    { kind: 'p', text: `${blank(f.partner)}${f.partnerContact.trim() ? `\nAttn: ${f.partnerContact.trim()}` : ''}\n${blank(f.partnerAddress)}` },
    { kind: 'p', text: `Re: Letter of Intent to Joint Venture, ${blank(f.propertyAddress)}` },
    { kind: 'p', text: `Dear ${f.partnerContact.trim() ? f.partnerContact.trim().split(',')[0] : blank(f.partner)}:` },
    { kind: 'p', text: `This letter is an offer only for a joint venture and is not an agreement binding upon any principal members. The terms and conditions set forth within this letter are preliminary and are subject to change at the sole discretion of both ${blank(f.partner)} (“${p}”) and ${blank(f.haniniEntity)} or an affiliated company, collectively, the (“Partners”). The specific terms of this joint venture are for the development of the Property as defined herein (the “Joint Venture Purpose”). The specific terms of the transaction are as found below.` },
    { kind: 'h', text: 'Proposed Terms' },
    { kind: 'p', text: `1. Property. ${blank(f.propertyAddress)} (the “Property”)${f.blockLots.trim() ? `, otherwise known as ${f.blockLots.trim()}` : ''}.` },
    { kind: 'p', text: `2. Partner 1. ${blank(f.partner)} | ${blank(f.partnerAddress)}` },
    { kind: 'p', text: `3. Partner 2. ${blank(f.haniniEntity)} | ${blank(f.haniniAddress)}` },
    { kind: 'p', text: `4. Joint Venture Entity. ${blank(f.haniniEntity)} (the “Entity”) holds or will hold the Property for the Joint Venture Purpose and for engaging in all activities and transactions which are necessary for the furtherance of the Joint Venture Purpose. The Entity shall not engage in any other activity except as set forth in this paragraph.` },
    { kind: 'p', text: '5. Negotiations. The Partners agree to use good faith and their best efforts to conclude a Final Agreement. In the event that a Final Agreement is not signed for any reason, the Partners shall each have the right to terminate the negotiations without liability to the other party. Both Partners agree not to negotiate or enter into discussions with any other person or firm, or solicit or encourage, either directly or indirectly, or furnish information to any other person or firm, with respect to a similar business arrangement, until following any such termination.' },
    { kind: 'p', text: '6. Partner Shares. The Partners shall each hold a percentage of the total ownership interests of the Entity.' },
    { kind: 'p', text: `7. ${p} Shares. ${blank(f.partnerShare)}% ownership interest in the Entity${f.shareTiming.trim() ? `, issued ${f.shareTiming.trim()}` : ''}.` },
    { kind: 'p', text: `8. ${p} Buy-In. ${f.buyIn.trim() ? (/^[\d,.]+$/.test(f.buyIn.trim()) ? `$${f.buyIn.trim()}` : f.buyIn.trim()) : '__________'}` },
    { kind: 'p', text: '9. Fees. At certain milestones throughout the Joint Venture Purpose, the Project will incur certain fees payable to its vendors. The fees will be payable from the Entity in a distribution equal to the percentage of shares held. Fees will include all fees related to the project except as excluded herein.' },
  ];
  let n = 10;
  if (f.constructionCost.trim()) blocks.push({ kind: 'p', text: `${n++}. Project Construction Costs. $${f.constructionCost.trim()}.` });
  if (f.partnerIsGc === 'yes') {
    blocks.push({ kind: 'p', text: `${n++}. Construction Contract. ${p} will be awarded the General Contractor agreement at the signing of the Partnership Agreement. This contract will be a Guaranteed Maximum Price (“GMP”) using the form contract of AIA A102-2017 as is standard practice for lending institutions.` });
    blocks.push({ kind: 'p', text: `${n++}. Construction Profit Share. As part of the GMP, ${p} will charge the project a fee determined to be market value without special considerations or concessions to the project.${f.feeSplit.trim() ? ` The fee shall be split between the Partners as follows: ${f.feeSplit.trim()}.` : ''}` });
  }
  blocks.push(
    { kind: 'p', text: `${n++}. Contingencies. ${blank(f.contingencies)}` },
    { kind: 'p', text: `${n++}. Broker. ${blank(f.haniniEntity)} represents that it has not engaged the services of any broker or consultant in this transaction, and shall indemnify ${p} against any such other claim arising herewith in connection with the Joint Venture.` },
    { kind: 'p', text: `${n++}. Confidentiality. The Partners each will not, and will cause their Representatives not to, disclose to any person or entity or make any public statement of the Joint Venture or of this Letter of Intent without the prior written consent of the other party, except any disclosure required by law, prior to signing of the Partnership Agreement. If a party is required by law to make such disclosure, such party shall notify the other party in advance and furnish to such other party the proposed disclosure.` },
    { kind: 'p', text: 'The information in this letter is strictly confidential and must not be disclosed to any party other than the intended recipient without the express written consent of the Partners. This document has been prepared for the sole purpose of providing an offer for the proposed Joint Venture of the aforementioned property.' },
    { kind: 'p', text: 'Agreed and Accepted:' },
    { kind: 'sig', text: `${blank(f.haniniEntity)}\n\nSignature: _________________________\nName: _________________________\nTitle: _________________________\nDate: _________________________` },
    { kind: 'sig', text: `${blank(f.partner)}\n\nSignature: _________________________\nName: _________________________\nTitle: _________________________\nDate: _________________________` },
  );
  return blocks;
}

function Field({ label, value, onChange, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) {
  return (
    <label className="pt-form-field">
      <span>{label}</span>
      <input type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** Forms — create NDA, LOI and JV LOI documents for a task. Fill in the fields, preview, print or copy. */
export default function FormsView({ onBack }: { onBack: () => void }) {
  const [doc, setDoc] = useState<DocKind | null>(null);
  const [copied, setCopied] = useState(false);
  const [nda, setNda] = useState<NdaFields>({ partyA: '', partyB: '', project: '', purpose: '', effectiveDate: today(), termYears: '2', governingLaw: 'State of New Jersey' });
  const [loi, setLoi] = useState<LoiFields>({ date: today(), buyer: '', seller: '', propertyAddress: '', price: '', earnestMoney: '', dueDiligenceDays: '30', closingDate: '', expirationDate: '' });
  const [jv, setJv] = useState<JvFields>({ date: today(), partner: '', partnerShort: '', partnerContact: '', partnerAddress: '', haniniEntity: '', haniniAddress: '87 Halsey Street, Newark, NJ 07102', propertyAddress: '', blockLots: '', partnerShare: '', shareTiming: '', buyIn: '', constructionCost: '', partnerIsGc: 'yes', feeSplit: '', contingencies: 'None.' });

  const blocks: Block[] = useMemo(() => {
    if (doc === 'nda') return ndaDoc(nda);
    if (doc === 'loi') return loiDoc(loi);
    if (doc === 'jv') return jvDoc(jv);
    return [];
  }, [doc, nda, loi, jv]);

  const plainText = useMemo(() => blocks.map((b) => b.text).join('\n\n'), [blocks]);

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
      <h2 className="pt-subpage-title">Forms</h2>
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
        <button type="button" className={'pt-form-card' + (doc === 'jv' ? ' pt-form-card-on' : '')} onClick={() => setDoc('jv')}>
          <span className="pt-form-card-title">JV LOI</span>
          <span className="pt-form-card-sub">Letter of intent to joint venture</span>
        </button>
      </div>
      {doc === 'nda' && (
        <div className="pt-form-body">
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
          <div className="pt-doc" id="form-doc">
            {blocks.map((b, i) => (
              <p key={i} className={b.kind === 'title' ? 'pt-doc-title' : b.kind === 'sig' ? 'pt-doc-sig' : ''}>{b.text}</p>
            ))}
          </div>
        </div>
      )}
      {doc === 'loi' && (
        <div className="pt-form-body">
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
          <div className="pt-doc" id="form-doc">
            {blocks.map((b, i) => (
              <p key={i} className={b.kind === 'title' ? 'pt-doc-title' : b.kind === 'sig' ? 'pt-doc-sig' : ''}>{b.text}</p>
            ))}
          </div>
        </div>
      )}
      {doc === 'jv' && (
        <div className="pt-form-body">
          <div className="pt-form-fields">
            <Field label="Date" type="date" value={jv.date} onChange={(v) => setJv({ ...jv, date: v })} />
            <Field label="Partner (legal name)" value={jv.partner} onChange={(v) => setJv({ ...jv, partner: v })} placeholder="e.g. ABC Construction LLC" />
            <Field label="Partner short name" value={jv.partnerShort} onChange={(v) => setJv({ ...jv, partnerShort: v })} placeholder="e.g. ABC" />
            <Field label="Partner contact" value={jv.partnerContact} onChange={(v) => setJv({ ...jv, partnerContact: v })} placeholder="e.g. Jane Smith, Principal" />
            <Field label="Partner address" value={jv.partnerAddress} onChange={(v) => setJv({ ...jv, partnerAddress: v })} placeholder="e.g. 100 Main St, Newark, NJ 07102" />
            <Field label="Hanini entity" value={jv.haniniEntity} onChange={(v) => setJv({ ...jv, haniniEntity: v })} placeholder="e.g. 260 Washington St Urban Renewal LLC" />
            <Field label="Hanini address" value={jv.haniniAddress} onChange={(v) => setJv({ ...jv, haniniAddress: v })} />
            <Field label="Property address" value={jv.propertyAddress} onChange={(v) => setJv({ ...jv, propertyAddress: v })} placeholder="e.g. 260 Washington St, Newark, NJ 07102" />
            <Field label="Block / lots" value={jv.blockLots} onChange={(v) => setJv({ ...jv, blockLots: v })} placeholder="e.g. Block 60, Lots 3, 4, 5, 6" />
            <Field label="Partner ownership (%)" value={jv.partnerShare} onChange={(v) => setJv({ ...jv, partnerShare: v })} placeholder="e.g. 20" />
            <Field label="Ownership issued when" value={jv.shareTiming} onChange={(v) => setJv({ ...jv, shareTiming: v })} placeholder="e.g. upon completion of the project" />
            <Field label="Partner buy-in" value={jv.buyIn} onChange={(v) => setJv({ ...jv, buyIn: v })} placeholder="e.g. 2,000,000 or None" />
            <Field label="Construction cost ($)" value={jv.constructionCost} onChange={(v) => setJv({ ...jv, constructionCost: v })} placeholder="optional, e.g. 25,500,000" />
            <label className="pt-form-field">
              <span>Partner is the GC (GMP)</span>
              <select value={jv.partnerIsGc} onChange={(e) => setJv({ ...jv, partnerIsGc: e.target.value })}>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </label>
            <Field label="GC fee split (optional)" value={jv.feeSplit} onChange={(v) => setJv({ ...jv, feeSplit: v })} placeholder="e.g. Partner 80%, Hanini 20%" />
            <Field label="Contingencies" value={jv.contingencies} onChange={(v) => setJv({ ...jv, contingencies: v })} />
          </div>
          <div className="pt-form-actions">
            <button type="button" className="pt-acc-save" onClick={printDoc}>Print / Save as PDF</button>
            <button type="button" className="pt-acc-save" onClick={copyDoc}>{copied ? 'Copied' : 'Copy text'}</button>
          </div>
          <div className="pt-doc" id="form-doc">
            {blocks.map((b, i) => (
              <p key={i} className={b.kind === 'title' ? 'pt-doc-title' : b.kind === 'sig' ? 'pt-doc-sig' : b.kind === 'h' ? 'pt-doc-h' : ''}>{b.text}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
