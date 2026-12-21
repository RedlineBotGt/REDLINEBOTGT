
// ======================================
// WEBLINE GT - INICIO PRINCIPAL
// ======================================

import { initializeMenu } from "./menu.js";
import { initializeEvent } from "./event.js";
import { initializeReglamento } from "./reglamento.js";
import { initializeInfo } from "./info.js?v=info-t3-3";
import { initializeClasificacion } from "./clasificacion.js?v=clasif-t3-c5-10";
import { initializeTwitch } from "./twitch.js?v=twitch-chini-1";

// ======================================
// INICIAR APLICACIÓN
// ======================================

document.addEventListener("DOMContentLoaded", () => {

    // Inicializar menú flotante.
    initializeMenu();

    // Inicializar apartado de eventos.
    initializeEvent();

    // Inicializar apartado de reglamento.
    initializeReglamento();

    // Inicializar apartado de información.
    initializeInfo();

    // Inicializar apartado de clasificación.
    initializeClasificacion();

    // Inicializar apartado de Twitch.
    initializeTwitch();

});
