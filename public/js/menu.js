// ======================================
// WEBLINE GT - NAVEGACIÓN DESDE PRESENTACIÓN
// ======================================

import { initializeChat, closeChat } from "./chat.js";

export function initializeMenu({ chatAlreadyInitialized = false } = {}) {
    const menu = document.getElementById("floating-menu");
    const toggle = document.getElementById("menu-toggle");
    const panel = document.getElementById("menu-panel");
    const backdrop = document.getElementById("menu-backdrop");
    const welcomeScreen = document.getElementById("welcome-screen");

    const sections = {
        event: document.getElementById("event-section"),
        reglamento: document.getElementById("reglamento-section"),
        info: document.getElementById("info-section"),
        clasificacion: document.getElementById("clasificacion-section"),
        chat: document.getElementById("chat-section"),
        twitch: document.getElementById("twitch-section"),
        calendario: document.getElementById("calendario-section")
    };

    if (!menu || !toggle || !panel || !backdrop || !welcomeScreen ||
        Object.values(sections).some(section => !section)) {
        console.error("[MENU] No se encontraron los elementos.");
        return;
    }

    let chatInitialized = chatAlreadyInitialized;

    function closeMenu() {
        menu.classList.remove("open");
        backdrop.classList.remove("visible");
        toggle.setAttribute("aria-expanded", "false");
        panel.setAttribute("aria-hidden", "true");
    }

    function changeSection(section) {
        if (!sections[section]) return;

        Object.entries(sections).forEach(([name, element]) => {
            element.hidden = name !== section;
        });

        welcomeScreen.hidden = true;
        closeMenu();

        panel.querySelectorAll(".menu-button[data-section]").forEach(button => {
            const active = button.dataset.section === section;
            button.classList.toggle("active", active);
            button.setAttribute("aria-current", active ? "page" : "false");
        });

        if (section === "chat" && !chatInitialized) {
            initializeChat();
            chatInitialized = true;
        } else if (section !== "chat" && chatInitialized) {
            closeChat();
        }

        toggle.setAttribute("aria-label", "Volver a la presentación");
        toggle.classList.add("is-back");
    }

    function showWelcome() {
        Object.values(sections).forEach(section => { section.hidden = true; });
        welcomeScreen.hidden = false;
        closeMenu();
        if (chatInitialized) closeChat();
        toggle.setAttribute("aria-label", "Volver a la presentación");
        toggle.classList.remove("is-back");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    // Los botones de la presentación abren directamente cada sección.
    welcomeScreen.addEventListener("click", event => {
        const button = event.target.closest(".welcome-option[data-section]");
        if (!button || !welcomeScreen.contains(button)) return;
        event.preventDefault();
        event.stopPropagation();
        changeSection(button.dataset.section);
    });

    // El icono flotante funciona como botón de regreso a la presentación.
    toggle.addEventListener("click", showWelcome);

    // Se conserva la navegación secundaria del panel por compatibilidad.
    panel.querySelectorAll(".menu-button[data-section]").forEach(button => {
        button.addEventListener("click", () => changeSection(button.dataset.section));
    });

    backdrop.addEventListener("click", closeMenu);
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeMenu();
    });

    // La presentación es siempre la pantalla inicial.
    Object.values(sections).forEach(section => { section.hidden = true; });
    welcomeScreen.hidden = false;
    toggle.classList.remove("is-back");
    toggle.setAttribute("aria-label", "Volver a la presentación");

    console.log("[MENU] Navegación desde presentación inicializada.");
}
