// ======================================
// WEBLINE GT - INFO / CONFIGURACIÓN T3
// Visor PDF.js integrado en la web
// Archivo oficial: Configuración de Sala - REDLINE GT CUP 3 (2) (2).pdf
// ======================================

const PDF_URL = "/docs/Configuraci%C3%B3n%20de%20Sala%20-%20REDLINE%20GT%20CUP%203%20(2)%20(2).pdf";
const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

export function initializeInfo() {
    const section = document.getElementById("info-section");
    const pagesContainer = document.getElementById("info-pages");
    const pageLabel = document.getElementById("info-page");
    const downloadButton = document.getElementById("info-download");
    const previousButton = document.getElementById("info-prev");
    const nextButton = document.getElementById("info-next");
    const zoomOutButton = document.getElementById("info-zoom-out");
    const zoomInButton = document.getElementById("info-zoom-in");

    if (!section || !pagesContainer || !pageLabel || !downloadButton) {
        console.error("[INFO] No se encontró el visor PDF.");
        return;
    }

    if (section.dataset.initialized === "true") return;
    section.dataset.initialized = "true";

    let pdfDocument = null;
    let currentPage = 1;
    let zoom = 1;
    let pageCanvases = [];
    let rendering = false;
    let hasRendered = false;

    const renderWhenVisible = () => {
        if (!pdfDocument || section.hidden || rendering || hasRendered) return;
        requestAnimationFrame(async () => {
            if (section.hidden || hasRendered) return;
            await renderPages();
            hasRendered = true;
        });
    };

    const visibilityObserver = new MutationObserver(renderWhenVisible);
    visibilityObserver.observe(section, { attributes: true, attributeFilter: ["hidden"] });

    const updateControls = () => {
        pageLabel.textContent = pdfDocument
            ? `${currentPage} / ${pdfDocument.numPages} páginas`
            : "Cargando configuración…";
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

                canvas.className = "info-page-canvas";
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
            console.error("[INFO] Error al representar una página:", error);
            pagesContainer.innerHTML = '<p class="info-viewer-error">No se ha podido mostrar la configuración. Comprueba tu conexión e inténtalo de nuevo.</p>';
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
            link.download = "Configuracion-de-Sala-REDLINE-GT-CUP-3.pdf";
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        } catch (error) {
            console.error("[INFO] Error al descargar el PDF:", error);
            window.alert("No se ha podido descargar la configuración. Inténtalo de nuevo.");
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
            renderWhenVisible();
            console.log(`[INFO] PDF cargado: ${pdfDocument.numPages} páginas.`);
        } catch (error) {
            console.error("[INFO] No se pudo cargar el PDF:", error);
            pageLabel.textContent = "No se pudo cargar la configuración";
            pagesContainer.innerHTML = '<p class="info-viewer-error">No se ha podido cargar la configuración. Comprueba tu conexión e inténtalo de nuevo.</p>';
        }
    })();
}
