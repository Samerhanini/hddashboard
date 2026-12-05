'use client';

/** Legal view (Dec 5, 2026): button added to the T5 bar in every project view.
 * Nothing is wired up yet — Samer hasn't said what belongs here. */
export default function LegalView() {
  return (
    <section className="pt-card" id="project-legal">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Legal</h2>
      </div>
      <div className="pt-empty">No legal documents linked to this project yet.</div>
    </section>
  );
}
