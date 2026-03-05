type SortState = { column: string; direction: "asc" | "desc" } | null;

const STATUS_CLASSES: Record<string, string> = {
  ACTIVE: "active",
  PAUSED: "paused",
  DELETED: "deleted",
  ARCHIVED: "deleted",
};

export function renderDataTable(container: HTMLElement, data: any[]): void {
  if (!Array.isArray(data) || data.length === 0) {
    container.innerHTML = `<div class="data-table-wrapper"><div class="data-table-empty">No data returned</div></div>`;
    return;
  }

  // Extract columns from all rows
  const colSet = new Set<string>();
  for (const row of data) {
    if (typeof row === "object" && row !== null) {
      for (const key of Object.keys(row)) colSet.add(key);
    }
  }
  const columns = Array.from(colSet);

  // Prioritize certain columns
  const priority = ["id", "name", "status", "effective_status", "title", "objective", "created_time"];
  columns.sort((a, b) => {
    const ai = priority.indexOf(a);
    const bi = priority.indexOf(b);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.localeCompare(b);
  });

  let sortState: SortState = null;

  function render() {
    let sorted = [...data];
    if (sortState) {
      const { column, direction } = sortState;
      sorted.sort((a, b) => {
        const av = a[column] ?? "";
        const bv = b[column] ?? "";
        const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
        return direction === "asc" ? cmp : -cmp;
      });
    }

    const wrapper = document.createElement("div");
    wrapper.className = "data-table-wrapper";

    const table = document.createElement("table");
    table.className = "data-table";

    // Header
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    for (const col of columns) {
      const th = document.createElement("th");
      const isActive = sortState?.column === col;
      const arrow = isActive ? (sortState!.direction === "asc" ? "\u25B2" : "\u25BC") : "\u25B4";
      th.innerHTML = `${col}<span class="sort-arrow${isActive ? " active" : ""}">${arrow}</span>`;
      th.addEventListener("click", () => {
        if (sortState?.column === col) {
          sortState = { column: col, direction: sortState.direction === "asc" ? "desc" : "asc" };
        } else {
          sortState = { column: col, direction: "asc" };
        }
        render();
      });
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Body
    const tbody = document.createElement("tbody");
    for (const row of sorted) {
      const tr = document.createElement("tr");
      for (const col of columns) {
        const td = document.createElement("td");
        const val = row[col];

        if (col === "id") {
          td.className = "cell-id";
          td.textContent = String(val ?? "");
        } else if (col === "status" || col === "effective_status") {
          const status = String(val ?? "").toUpperCase();
          const cls = STATUS_CLASSES[status] || "";
          td.innerHTML = `<span class="cell-status ${cls}">${val ?? ""}</span>`;
        } else if (typeof val === "object" && val !== null) {
          td.textContent = JSON.stringify(val);
          td.title = JSON.stringify(val, null, 2);
        } else {
          td.textContent = val === null || val === undefined ? "" : String(val);
        }

        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrapper.appendChild(table);

    container.innerHTML = "";
    container.appendChild(wrapper);
  }

  render();
}
