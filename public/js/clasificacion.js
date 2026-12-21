
// ======================================
// WEBLINE GT - CLASIFICACIÓN
// ======================================

export function initializeClasificacion() {

    const container = document.getElementById(
        "clasificacion-container"
    );

    const status = document.getElementById(
        "clasificacion-status"
    );

    const refreshButton = document.getElementById(
        "clasificacion-refresh"
    );

    if (!container || !status || !refreshButton) {
        console.error(
            "[CLASIFICACION] No se encontraron los elementos."
        );
        return;
    }

    const TOTAL_COLUMNS = 15;
    const FILAS_LOGOS = 7;

    const IMAGENES = {
        cupmediano:
            "https://res.cloudinary.com/iir4vyqc/image/upload/f_auto,q_auto/1000110668",

        horizontal:
            "https://res.cloudinary.com/iir4vyqc/image/upload/f_auto,q_auto/1000110671",

        gt7:
            "https://res.cloudinary.com/iir4vyqc/image/upload/f_auto,q_auto/1000110670"
    };

    let loading = false;

    // ======================================
    // MOSTRAR MENSAJE
    // ======================================

    function showMessage(message, type = "") {

        container.replaceChildren();

        const element = document.createElement("div");

        element.className = `message ${type}`.trim();
        element.textContent = message;

        container.appendChild(element);
    }

    // ======================================
    // CREAR CELDA CON LOGO
    // ======================================

    function createLogoCell(
        className,
        imageUrl,
        alt,
        colSpan,
        rowSpan
    ) {

        const cell = document.createElement("td");

        cell.className =
            `clasificacion-logo-cell ${className}`;

        cell.colSpan = colSpan;
        cell.rowSpan = rowSpan;

        const image = document.createElement("img");

        image.src = imageUrl;
        image.alt = alt;
        image.loading = "eager";

        cell.appendChild(image);

        return cell;
    }

    // ======================================
    // CREAR TÍTULO CAMPEONATO
    // ======================================

    function createChampionshipCell(text) {

        const cell = document.createElement("td");

        cell.className = "clasificacion-titulo-campeonato";

        cell.colSpan = TOTAL_COLUMNS;
        cell.rowSpan = 1;

        cell.textContent = text;

        cell.style.color = "#00ff66";
        cell.style.fontWeight = "900";
        cell.style.textAlign = "center";

        return cell;
    }

    // ======================================
    // CONSTRUIR FILAS DE LA TABLA
    // ======================================

    function renderTable(rows) {

        if (!Array.isArray(rows) || rows.length === 0) {
            showMessage(
                "No hay datos disponibles en la clasificación."
            );
            return;
        }

        // CONTENEDOR GENERAL: LOGOS, SUBTÍTULO Y CLASIFICACIÓN
        const wrapper = document.createElement("div");
        wrapper.className = "clasificacion-table-wrapper";

        // ==================================
        // 1. BLOQUE DE LOGOTIPOS
        // ==================================
        const logoTable = document.createElement("table");
        logoTable.className = "clasificacion-table clasificacion-logos-table";

        const logoBody = document.createElement("tbody");

        for (let rowIndex = 0; rowIndex < FILAS_LOGOS; rowIndex++) {
            const tr = document.createElement("tr");

            if (rowIndex === 0) {
                tr.appendChild(
                    createLogoCell(
                        "logo-cup",
                        IMAGENES.cupmediano,
                        "REDLINE GTCUP",
                        2,
                        7
                    )
                );

                tr.appendChild(
                    createLogoCell(
                        "logo-horizontal",
                        IMAGENES.horizontal,
                        "REDLINE GT",
                        12,
                        4
                    )
                );

                tr.appendChild(
                    createLogoCell(
                        "logo-gt7",
                        IMAGENES.gt7,
                        "Gran Turismo 7",
                        1,
                        7
                    )
                );
            }

            logoBody.appendChild(tr);
        }

        logoTable.appendChild(logoBody);
        wrapper.appendChild(logoTable);

        // ==================================
        // 2. SUBTÍTULO DEBAJO DE LAS IMÁGENES
        // ==================================
        const championshipTitle = document.createElement("div");
        championshipTitle.className = "clasificacion-titulo-campeonato";
        championshipTitle.textContent =
            "CLASIFICACIÓN GENERAL T3 CAMPEONATO INDIVIDUAL TOYOTA 86 Gr4";
        championshipTitle.style.cssText =
            "display:block;width:100%;box-sizing:border-box;padding:10px 6px;" +
            "background:#111;color:#00ff66;font-weight:900;text-align:center;" +
            "font-size:12px;border-bottom:2px solid #00ff66;";

        wrapper.appendChild(championshipTitle);

        // ==================================
        // 3. TABLA COMPLETA DE DATOS B8:P34
        // ==================================
        const dataTable = document.createElement("table");
        dataTable.className = "clasificacion-table";

        const dataBody = document.createElement("tbody");

        rows.forEach((row, index) => {
            const tr = document.createElement("tr");

            for (let column = 0; column < TOTAL_COLUMNS; column++) {
                const td = document.createElement("td");
                td.textContent = row[column] ?? "";
                tr.appendChild(td);
            }

            tr.dataset.row = String(index + 8);
            dataBody.appendChild(tr);
        });

        dataTable.appendChild(dataBody);
        wrapper.appendChild(dataTable);

        container.replaceChildren(wrapper);

        status.textContent =
            `${rows.length} filas de clasificación`;
    }

    // ======================================
    // CARGAR DATOS
    // ======================================

    async function loadClasificacion() {

        if (loading) {
            return;
        }

        loading = true;

        refreshButton.disabled = true;
        refreshButton.textContent = "CARGANDO...";

        status.textContent = "Actualizando datos...";

        if (!container.querySelector("table")) {
            showMessage("Cargando clasificación...");
        }

        try {

            const response = await fetch(
                "/api/clasificacion",
                {
                    method: "GET",
                    credentials: "same-origin",
                    headers: {
                        "Accept": "application/json"
                    }
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {

                throw new Error(
                    result.error ||
                    "No se pudo cargar la clasificación."
                );
            }

            renderTable(result.values);

        } catch (error) {

            console.error(
                "[CLASIFICACION] Error:",
                error
            );

            status.textContent = "No se pudo actualizar";

            showMessage(
                error.message ||
                "Error cargando la clasificación.",
                "error"
            );

        } finally {

            loading = false;

            refreshButton.disabled = false;
            refreshButton.textContent = "↻ ACTUALIZAR";

        }
    }

    // ======================================
    // ACTUALIZAR MANUALMENTE
    // ======================================

    refreshButton.addEventListener(
        "click",
        loadClasificacion
    );

    // ======================================
    // INICIO
    // ======================================

    loadClasificacion();

    console.log(
        "[CLASIFICACION] Módulo inicializado."
    );
}
