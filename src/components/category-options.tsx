type Option = {
  categoryId: string;
  category: string;
  areaId: string;
  area: string;
  isConfidential: boolean;
  requiresApproval: boolean;
};

/** Categorías agrupadas por área, para usar dentro de un <select>. */
export function CategoryOptions({ options }: { options: Option[] }) {
  return [...Map.groupBy(options, (o) => o.areaId).values()].map((items) => (
    <optgroup
      key={items[0].areaId}
      label={items[0].isConfidential ? `${items[0].area} (confidencial)` : items[0].area}
    >
      {items.map((o) => (
        <option key={o.categoryId} value={o.categoryId}>
          {o.requiresApproval ? `${o.category} (requiere aprobación)` : o.category}
        </option>
      ))}
    </optgroup>
  ));
}
