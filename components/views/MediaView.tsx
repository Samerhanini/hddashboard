'use client';

/** Media view (Dec 5, 2026): button added to the T5 bar in every project view.
 * Nothing is wired up yet — Samer hasn't said what belongs here. */
export default function MediaView() {
  return (
    <section className="pt-card" id="project-media">
      <div className="pt-proj-head">
        <h2 className="pt-h2">Media</h2>
      </div>
      <div className="pt-empty">No media linked to this project yet.</div>
    </section>
  );
}
