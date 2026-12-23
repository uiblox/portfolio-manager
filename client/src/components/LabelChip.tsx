import type { Label } from "../api";

export default function LabelChip({ label }: { label: Pick<Label, "name" | "color"> }) {
  return (
    <span className="chip" style={{ background: label.color + "26", color: label.color, borderColor: label.color + "66" }}>
      {label.name}
    </span>
  );
}
