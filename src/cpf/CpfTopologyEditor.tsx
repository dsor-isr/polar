type Props = { members: string[]; matrix: number[]; name: (id: string) => string; disabled: boolean; onChange: (matrix: number[]) => void };

// Each row is a member using the progress of the members checked in its columns.
export function CpfTopologyEditor({ members, matrix, name, disabled, onChange }: Props) {
  const n = members.length;
  return <div className="cpf-matrix"><table className="cpf-topology" aria-label="Fleet topology">
    <thead><tr><th scope="col">Uses</th>{members.map(id => <th key={id} scope="col" title={name(id)}>{name(id)}</th>)}</tr></thead>
    <tbody>{members.map((row, r) => <tr key={row}><th scope="row" title={name(row)}>{name(row)}</th>{members.map((column, c) => <td key={column}>
      <input type="checkbox" aria-label={`${name(row)} uses ${name(column)}`} disabled={disabled || r === c} checked={matrix[r * n + c] === 1}
        onChange={event => onChange(matrix.map((value, index) => index === r * n + c ? Number(event.target.checked) : value))} /></td>)}</tr>)}</tbody>
  </table></div>;
}
