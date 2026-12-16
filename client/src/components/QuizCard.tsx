// A quiz as a card: the same shape on My quizzes (make and manage) and Host (run a game);
// only the actions differ.
import type { ReactNode } from "react";

export default function QuizCard({ title, meta, description, error, children }: {
  title: string;
  meta: string;
  description?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="card quiz-card">
      <h3 dir="auto">{title}</h3>
      {description && <p className="muted" dir="auto">{description}</p>}
      <span className="muted small">{meta}</span>
      <div className="row" data-reveal="">{children}</div>
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}
