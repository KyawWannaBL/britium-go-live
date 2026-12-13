import "@/styles/enterpriseWorkflow.css";

type WorkspaceSection = readonly [target: string, label: string];

export default function WorkspaceSections({ label, sections }: {
  label: string;
  sections: readonly WorkspaceSection[];
}) {
  return (
    <nav className="be-operations-shortcuts" aria-label={label}>
      {sections.map(([target, title]) => (
        <button key={target} type="button" aria-controls={target} onClick={() => {
          const section = document.getElementById(target);
          section?.focus({ preventScroll: true });
          section?.scrollIntoView({ block: "start" });
        }}>
          {title}
        </button>
      ))}
    </nav>
  );
}
