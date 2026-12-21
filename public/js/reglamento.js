// ======================================
// WEBLINE GT - REGLAMENTO TEMPORADA 3
// Visor PDF.js: renderizado dentro de la web
// ======================================

const PDF_URL = "/docs/Reglamento%20Temporada%203%20-%20REDLINE%20GT%20CUP%20(1).pdf";
const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

export function initializeReglamento() {
    const section = document.getElementById("reglamento-section");
    const pagesContainer = document.getElementById("reglamento-pages");
    const pageLabel = document.getElementById("reglamento-page");
    const downloadButton = document.getElementById("reglamento-download");
    const previousButton = document.getElementById("reglamento-prev");
    const nextButton = document.getElementById("reglamento-next");
    const zoomOutButton = document.getElementById("reglamento-zoom-out");
    const zoomInButton = document.getElementById("reglamento-zoom-in");

    if (!section || !pagesContainer || !pageLabel || !downloadButton) {
        console.error("[REGLAMENTO] No se encontró el visor PDF.");
        return;
    }

    if (section.dataset.initialized === "true") return;
    section.dataset.initialized = "true";

    let pdfDocument = null;
    let currentPage = 1;
    let zoom = 1;
    let pageCanvases = [];
    let rendering = false;

    const updateControls = () => {
        pageLabel.textContent = pdfDocument
            ? `${currentPage} / ${pdfDocument.numPages} páginas`
            : "Cargando reglamento…";
        previousButton.disabled = !pdfDocument || currentPage <= 1;
        nextButton.disabled = !pdfDocument || currentPage >= pdfDocument.numPages;
    };

    const renderPages = async () => {
        if (!pdfDocument || rendering) return;
        rendering = true;
        pagesContainer.replaceChildren();
        pageCanvases = [];

        try {
            const containerWidth = Math.max(280, pagesContainer.clientWidth - 24);
            for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber++) {
                const page = await pdfDocument.getPage(pageNumber);
                const baseViewport = page.getViewport({ scale: 1 });
                const scale = Math.min(1.6, (containerWidth / baseViewport.width) * zoom);
                const viewport = page.getViewport({ scale });
                const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
                const canvas = document.createElement("canvas");
                const context = canvas.getContext("2d", { alpha: false });

                canvas.className = "reglamento-page-canvas";
                canvas.dataset.page = String(pageNumber);
                canvas.width = Math.floor(viewport.width * pixelRatio);
                canvas.height = Math.floor(viewport.height * pixelRatio);
                canvas.style.width = `${Math.floor(viewport.width)}px`;
                canvas.style.height = `${Math.floor(viewport.height)}px`;
                pagesContainer.appendChild(canvas);
                pageCanvases.push(canvas);

                await page.render({
                    canvasContext: context,
                    viewport,
                    transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0]
                }).promise;
            }
        } catch (error) {
            console.error("[REGLAMENTO] Error al representar una página:", error);
            pagesContainer.innerHTML = '<p class="reglamento-viewer-error">No se ha podido mostrar el reglamento. Comprueba tu conexión e inténtalo de nuevo.</p>';
        } finally {
            rendering = false;
        }
    };

    previousButton.addEventListener("click", () => {
        currentPage = Math.max(1, currentPage - 1);
        updateControls();
        pageCanvases[currentPage - 1]?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    nextButton.addEventListener("click", () => {
        currentPage = Math.min(pdfDocument?.numPages || 1, currentPage + 1);
        updateControls();
        pageCanvases[currentPage - 1]?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    zoomOutButton.addEventListener("click", async () => {
        if (zoom <= 0.7) return;
        zoom = Math.max(0.7, +(zoom - 0.15).toFixed(2));
        await renderPages();
    });

    zoomInButton.addEventListener("click", async () => {
        if (zoom >= 2) return;
        zoom = Math.min(2, +(zoom + 0.15).toFixed(2));
        await renderPages();
    });

    downloadButton.addEventListener("click", async () => {
        const originalText = downloadButton.textContent;
        downloadButton.disabled = true;
        downloadButton.textContent = "PREPARANDO DESCARGA…";
        try {
            const response = await fetch(PDF_URL);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = objectUrl;
            link.download = "Reglamento-Temporada-3-REDLINE-GT-CUP.pdf";
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        } catch (error) {
            console.error("[REGLAMENTO] Error al descargar el PDF:", error);
            window.alert("No se ha podido descargar el reglamento. Inténtalo de nuevo.");
        } finally {
            downloadButton.disabled = false;
            downloadButton.textContent = originalText;
        }
    });

    (async () => {
        try {
            const pdfjs = await import(PDFJS_URL);
            pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
            const loadingTask = pdfjs.getDocument(PDF_URL);
            pdfDocument = await loadingTask.promise;
            updateControls();
            await renderPages();
            console.log(`[REGLAMENTO] PDF cargado: ${pdfDocument.numPages} páginas.`);
        } catch (error) {
            console.error("[REGLAMENTO] No se pudo cargar el PDF:", error);
            pageLabel.textContent = "No se pudo cargar el reglamento";
            pagesContainer.innerHTML = '<p class="reglamento-viewer-error">No se ha podido cargar el reglamento. Comprueba tu conexión e inténtalo de nuevo.</p>';
        }
    })();
}