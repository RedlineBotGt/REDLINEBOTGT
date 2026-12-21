// ======================================
// WEBLINE GT - REGLAMENTO TEMPORADA 3
// ======================================

export function initializeReglamento() {
    const section = document.getElementById("reglamento-section");
    const pdfFrame = document.getElementById("reglamento-pdf");

    if (!section || !pdfFrame) {
        console.error("[REGLAMENTO] No se encontró el visor PDF.");
        return;
    }

    if (section.dataset.initialized === "true") {
        return;
    }

    section.dataset.initialized = "true";

    pdfFrame.addEventListener("error", () => {
        console.error("[REGLAMENTO] No se pudo cargar el PDF de la Temporada 3.");
    });

    console.log("[REGLAMENTO] Visor del PDF de Temporada 3 preparado.");
}
