import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Label } from "../api";
import ErrorText from "../components/ErrorText";
import LabelChip from "../components/LabelChip";

export default function Labels() {
  const qc = useQueryClient();
  const { data: labels = [] } = useQuery({ queryKey: ["labels"], queryFn: api.labels });
  const [editing, setEditing] = useState<Label | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#6366f1");

  const reset = () => { setEditing(null); setName(""); setColor("#6366f1"); };
  const refresh = () => qc.invalidateQueries();
  const save = useMutation({
    mutationFn: () => api.saveLabel({ id: editing?.id, name, color }),
    onSuccess: () => { reset(); refresh(); },
  });
  const del = useMutation({ mutationFn: api.deleteLabel, onSuccess: refresh });

  return (
    <>
      <h2>Labels</h2>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input placeholder="Label (e.g. dividend)" value={name} onChange={(e) => setName(e.target.value)} required />
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Label color" />
        <button type="submit">{editing ? "Save" : "Add label"}</button>
        {editing && <button type="button" className="ghost" onClick={reset}>Cancel</button>}
        <ErrorText error={save.error} />
      </form>
      <ErrorText error={del.error} />
      <table>
        <thead><tr><th>Label</th><th /></tr></thead>
        <tbody>
          {labels.map((l) => (
            <tr key={l.id}>
              <td><LabelChip label={l} /></td>
              <td className="r actions">
                <button className="ghost" onClick={() => { setEditing(l); setName(l.name); setColor(l.color); }}>Edit</button>
                <button className="ghost danger" onClick={() => { if (confirm(`Delete label "${l.name}"?`)) del.mutate(l.id); }}>Delete</button>
              </td>
            </tr>
          ))}
          {!labels.length && <tr><td colSpan={2} className="empty">No labels yet.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
