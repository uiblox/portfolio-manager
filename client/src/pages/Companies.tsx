import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Company } from "../api";
import ErrorText from "../components/ErrorText";

export default function Companies() {
  const qc = useQueryClient();
  const { data: companies = [] } = useQuery({ queryKey: ["companies"], queryFn: api.companies });
  const [editing, setEditing] = useState<Company | null>(null);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");

  const reset = () => { setEditing(null); setName(""); setNotes(""); };
  const refresh = () => qc.invalidateQueries();
  const save = useMutation({
    mutationFn: () => api.saveCompany({ id: editing?.id, name, notes }),
    onSuccess: () => { reset(); refresh(); },
  });
  const del = useMutation({ mutationFn: api.deleteCompany, onSuccess: refresh });

  return (
    <>
      <h2>Asset management companies</h2>
      <form className="card form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <input placeholder="Company name (e.g. Fidelity)" value={name} onChange={(e) => setName(e.target.value)} required />
        <input placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <button type="submit">{editing ? "Save" : "Add company"}</button>
        {editing && <button type="button" className="ghost" onClick={reset}>Cancel</button>}
        <ErrorText error={save.error} />
      </form>
      <ErrorText error={del.error} />
      <table>
        <thead><tr><th>Name</th><th>Notes</th><th className="r">Holdings</th><th /></tr></thead>
        <tbody>
          {companies.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td><td>{c.notes}</td><td className="r">{c.holdingCount}</td>
              <td className="r actions">
                <button className="ghost" onClick={() => { setEditing(c); setName(c.name); setNotes(c.notes); }}>Edit</button>
                <button className="ghost danger" onClick={() => {
                  if (confirm(`Delete ${c.name}${c.holdingCount ? ` and its ${c.holdingCount} holding(s)` : ""}?`)) del.mutate(c.id);
                }}>Delete</button>
              </td>
            </tr>
          ))}
          {!companies.length && <tr><td colSpan={4} className="empty">No companies yet — add one above.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
