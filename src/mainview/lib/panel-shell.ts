export type PanelShell = {
  panel: HTMLDivElement;
  tabBar: HTMLDivElement;
  contentArea: HTMLDivElement;
  resultArea: HTMLDivElement;
};

/**
 * Create the standard panel DOM structure and mount it into the container.
 * Clears the container, then appends: panel > [title, tabBar, contentArea, resultArea].
 */
export function createPanelShell(container: HTMLElement, titleText: string): PanelShell {
  const panel = document.createElement("div");
  panel.className = "panel";

  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = titleText;
  panel.appendChild(title);

  const tabBar = document.createElement("div");
  tabBar.className = "subcmd-tabs";
  panel.appendChild(tabBar);

  const contentArea = document.createElement("div");
  panel.appendChild(contentArea);

  const resultArea = document.createElement("div");
  resultArea.className = "result-section";
  panel.appendChild(resultArea);

  container.innerHTML = "";
  container.appendChild(panel);

  return { panel, tabBar, contentArea, resultArea };
}
