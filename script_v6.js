import { db } from './firebase-config.js';
import { collection, getDocs, getDocsFromServer, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js";

// Capa de datos para Google Tag Manager (eventos de conversión)
window.dataLayer = window.dataLayer || [];

document.addEventListener('DOMContentLoaded', () => {
    // Referencias DOM
    const catalogContainer = document.getElementById('catalog-container');
    const openCartBtn = document.getElementById('open-cart-btn');
    const closeCartBtn = document.getElementById('close-cart-btn');
    const cartSidebar = document.getElementById('cart-sidebar');
    const cartOverlay = document.getElementById('cart-overlay');
    const cartItemsContainer = document.getElementById('cart-items-container');
    const cartTotalPrice = document.getElementById('cart-total-price');
    const cartCount = document.getElementById('cart-count');
    
    // Formulario de checkout
    const cartForm = document.getElementById('cart-form');
    
    // Formulario
    const inputName = document.getElementById('cart-name');
    const inputLastname = document.getElementById('cart-lastname');
    const inputAddress = document.getElementById('cart-address');
    const inputPhone = document.getElementById('cart-phone');
    const inputDate = document.getElementById('cart-date');
    const inputCommune = document.getElementById('cart-commune');
    const deliveryNotice = document.getElementById('delivery-notice');

    // Método de pago y datos de transferencia
    const inputPayment = document.getElementById('payment-method');
    const bankTransferBox = document.getElementById('bank-transfer-box');
    const copyBankDataBtn = document.getElementById('copy-bank-data-btn');
    const ticketBankBox = document.getElementById('ticket-bank-box');
    const ticketCopyBankBtn = document.getElementById('ticket-copy-bank-btn');

    // Navegación móvil (menú hamburguesa)
    const menuToggle = document.getElementById('menu-toggle');
    const navLinks = document.getElementById('nav-links');

    // Referencias Ticket de Pedido Confirmado (Stitch)
    const ticketOverlay = document.getElementById('ticket-overlay');
    const ticketModal = document.getElementById('ticket-modal');
    const closeTicketBtn = document.getElementById('close-ticket-btn');
    const btnCloseTicket = document.getElementById('btn-close-ticket');
    const ticketOrderId = document.getElementById('ticket-order-id');
    const ticketOrderDate = document.getElementById('ticket-order-date');
    const ticketItemsList = document.getElementById('ticket-items-list');
    const ticketTotalVal = document.getElementById('ticket-total-val');
    const ticketWspLink = document.getElementById('ticket-wsp-link');
    const ticketDeliveryText = document.getElementById('ticket-delivery-text');

    // Reglas reales de despacho por comuna / zona
    // 'label' se usa solo para mostrar en pantalla; 'comuna' es el valor corto que se guarda en la app de pedidos.
    const DELIVERY_ZONES = {
        parral: {
            label: 'Parral (Radio urbano)',
            comuna: 'Parral',
            addressPlaceholder: 'Ej: Calle Los Olivos 123, Parral',
            notice: '🏡 Despacho GRATIS en radio urbano de Parral, de lunes a viernes desde las 15:00 hrs. Pedidos recibidos hasta las 18:00 hrs del día anterior al despacho.'
        },
        talca: {
            label: 'Talca (Entrega programada / a convenir)',
            comuna: 'Talca',
            addressPlaceholder: 'Ej: Feria Agroecológica Plaza Los Tulipanes, Talca',
            notice: '🤝 Entrega a convenir en Talca: Feria Agroecológica (Plaza Los Tulipanes, frente a Líder), Mall Go Florida u otro punto/día/hora a coordinar por WhatsApp.'
        },
        otra: {
            label: 'Otra ciudad (Envío por pagar)',
            comuna: 'Otra ciudad',
            addressPlaceholder: 'Ej: Calle Arturo Prat 456, Santiago',
            notice: '📦 Envío por pagar vía courier (solo conservas y mermeladas en frasco) a coordinar por WhatsApp.'
        }
    };

    const getDeliveryZone = () => (inputCommune && DELIVERY_ZONES[inputCommune.value]) || null;

    // Hora local de Chile (America/Santiago) para respetar el corte de las 18:00 hrs
    const getChileNow = () => {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Santiago',
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', hour12: false
        }).formatToParts(new Date());
        const get = (t) => parts.find(p => p.type === t).value;
        return { y: +get('year'), m: +get('month'), d: +get('day'), h: +get('hour') };
    };

    const formatIsoDate = (date) =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

    // Fecha mínima de despacho: respeta el corte de las 18:00 hrs del día anterior.
    // Después de las 18:00 (hora Chile) el mínimo salta a pasado mañana.
    const setupMinDispatchDate = () => {
        if (!inputDate) return;
        const now = getChileNow();
        const base = new Date(now.y, now.m - 1, now.d);
        base.setDate(base.getDate() + (now.h >= 18 ? 2 : 1));
        const minStr = formatIsoDate(base);
        inputDate.min = minStr;
        if (!inputDate.value || inputDate.value < minStr) inputDate.value = minStr;
    };

    // Actualiza placeholder y aviso dinámico según comuna elegida
    const updateDeliveryFeedback = () => {
        const zone = getDeliveryZone();
        if (inputAddress) inputAddress.placeholder = zone ? zone.addressPlaceholder : 'Dirección o punto de encuentro';
        if (deliveryNotice) {
            if (zone) {
                deliveryNotice.textContent = zone.notice;
                deliveryNotice.hidden = false;
            } else {
                deliveryNotice.textContent = '';
                deliveryNotice.hidden = true;
            }
        }
    };

    if (inputCommune) inputCommune.addEventListener('change', updateDeliveryFeedback);
    setupMinDispatchDate();
    updateDeliveryFeedback();

    let products = [];
    let cart = JSON.parse(localStorage.getItem('mtc_cart')) || [];

    // Funciones de Formateo
    const formatPrice = (price) => {
        return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(price);
    };

    // Peso, Gramaje o Mililitros (campo "peso" del mantenedor de productos de la App de Pedidos)
    const getPeso = (product) => {
        if (!product || product.peso === undefined || product.peso === null) return '';
        return String(product.peso).trim();
    };

    // Escapar texto libre ingresado en la app antes de inyectarlo en HTML
    const escapeHtml = (str) => String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    // Helper para normalizar URL de imagen
    const normalizeImage = (img) => {
        if (!img) return 'logo.jpeg';
        let clean = String(img).trim();
        // Evitar inyección de Base64 excesivo que ralentiza el renderizado del navegador
        if (clean.startsWith('data:image/') && clean.length > 50000) {
            return 'logo.jpeg';
        }

        // Mapeo inteligente para fotos de panes y productos optimizados
        // Evita descargar fotos gigantescas de cámara (DSC_*.jpg de 4-5MB) o rutas desactualizadas
        if (clean.includes('DSC_0263')) return 'pan_2.jpg';
        if (clean.includes('DSC_0284')) return 'pan_3.jpg';
        if (clean.includes('DSC_0287')) return 'pan_4.jpg';
        if (clean.includes('pan_real') || clean.includes('Pan_1')) return 'pan_1.jpg';
        if (clean.endsWith('cebolla.png') || clean.includes('mermelada%20de%20cebolla.png') || clean.includes('mermelada de cebolla.png')) return 'cebolla.jpg';
        if (clean.endsWith('frambuesa.png') || clean.includes('mermelada%20de%20frambuesa.png') || clean.includes('mermelada de frambuesa.png')) return 'frambuesa.jpg';
        if (clean.endsWith('Mermelada Mora 2.jpg')) return 'Mermelada Mora 2.jpeg';

        if (!clean.startsWith('http://') && !clean.startsWith('https://') && !clean.startsWith('data:')) {
            clean = clean.replace(/^\/+/, '');
        }
        try {
            return encodeURI(decodeURI(clean));
        } catch (e) {
            return clean;
        }
    };

    // Ordenar productos
    const sortProducts = (list) => {
        return [...list].sort((a, b) => {
            const numA = parseInt(String(a.id).replace(/\D/g, ''), 10);
            const numB = parseInt(String(b.id).replace(/\D/g, ''), 10);
            if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
            return (a.nombre || '').localeCompare(b.nombre || '');
        });
    };

    const CACHE_KEY = 'mtc_web_products_v7';

    // Inicialización Instantánea (Stale-While-Revalidate)
    const init = async () => {
        // Estado inicial del recuadro de datos bancarios
        updatePaymentUI();

        // Limpiar versiones viejas de caché
        try {
            localStorage.removeItem('mtc_web_products_cache');
            localStorage.removeItem('mtc_web_products_v4');
            localStorage.removeItem('mtc_web_products_v5');
            localStorage.removeItem('mtc_web_products_v6');
            localStorage.removeItem('mtc_products');
        } catch(e){}

        // 1. Carga ultra-rápida desde caché v7 o productos.json estático para FCP inmediato (0ms)
        try {
            const cached = localStorage.getItem(CACHE_KEY);
            if (cached) {
                products = sortProducts(JSON.parse(cached));
                renderCatalog();
            } else {
                const localRes = await fetch('./productos.json?v=21');
                if (localRes.ok) {
                    const localData = await localRes.json();
                    products = sortProducts(localData.map(p => ({ ...p, imagen: normalizeImage(p.imagen) })));
                    renderCatalog();
                }
            }
        } catch (e) {
            console.warn("Carga rápida inicial fallback:", e);
        }

        updateCartUI();

        // 2. Consulta en segundo plano a Firestore para refrescar catálogo real en vivo
        try {
            let querySnapshot;
            try {
                querySnapshot = await getDocs(collection(db, "productos"));
            } catch (cacheErr) {
                querySnapshot = await getDocsFromServer(collection(db, "productos"));
            }
            if (!querySnapshot.empty) {
                const uniqueMap = new Map();

                querySnapshot.forEach((docSnap) => {
                    const data = docSnap.data();
                    const prodId = data.id !== undefined && data.id !== null ? String(data.id) : String(docSnap.id);
                    const normName = (data.nombre || '').toLowerCase().trim();
                    
                    const prodObj = {
                        ...data,
                        id: prodId,
                        imagen: normalizeImage(data.imagen)
                    };

                    // Desduplicar por nombre
                    if (!uniqueMap.has(normName) || prodId.startsWith('prod-')) {
                        uniqueMap.set(normName, prodObj);
                    }
                });

                const firestoreProducts = sortProducts(Array.from(uniqueMap.values()));
                
                // Actualizar y guardar en caché si hay datos válidos
                if (firestoreProducts.length > 0) {
                    products = firestoreProducts;
                    localStorage.setItem(CACHE_KEY, JSON.stringify(products));
                    renderCatalog();
                    updateCartUI();
                }
            }
        } catch (error) {
            console.error("Error cargando productos de Firebase:", error);
            if (products.length === 0) {
                catalogContainer.innerHTML = '<p style="text-align:center;color:red;">Error al cargar el catálogo. Por favor, intente más tarde.</p>';
            }
        }
    };

    // Renderizar Catálogo en un solo pase de renderizado ultra-rápido (0ms reflow)
    const renderCatalog = () => {
        if (!catalogContainer) return;
        
        // Los Panes de Pascua se producen en la línea de panadería, pero se agrupan
        // aparte para destacarlos como categoría propia dentro del catálogo.
        const isPanDePascua = (p) => /pascua/i.test(p.nombre || '');

        const categories = [
            { title: '🎁 Packs en Oferta', match: (p) => p.categoria === 'packs' },
            { title: '🎄 Panes de Pascua', match: (p) => isPanDePascua(p) },
            { title: '🥖 Panadería Artesanal', match: (p) => p.categoria === 'panaderia' && !isPanDePascua(p) },
            { title: '🍓 Mermeladas Gourmet', match: (p) => p.categoria === 'mermeladas' },
            { title: '🧄 Salsas y Conservas', match: (p) => p.categoria === 'conservas' },
            { title: '🍲 Alimentos (Almuerzos, Cóctel y Otros)', match: (p) => p.categoria === 'alimentos' },
            { title: '🍹 Bebidas', match: (p) => p.categoria === 'bebidas' },
            { title: '🫒 Aceites', match: (p) => p.categoria === 'aceites' }
        ];

        let renderedCount = 0;
        let htmlBuffer = '';

        for (const { title, match } of categories) {
            const categoryProducts = products.filter(p => {
                const isEnabled = p.disponibleWeb !== false && p.publicadoWeb !== false;
                return match(p) && isEnabled;
            });
            
            if (categoryProducts.length > 0) {
                renderedCount += categoryProducts.length;
                htmlBuffer += `
                    <div class="category-block">
                        <h3>${title}</h3>
                        <div class="product-grid">
                `;
                
                categoryProducts.forEach(product => {
                    const tagHtml = product.tag ? `<span class="product-tag">${product.tag}</span>` : '';
                    const pesoVal = getPeso(product);
                    const pesoHtml = pesoVal ? `<span class="product-weight" title="Peso / Contenido neto">⚖️ ${escapeHtml(pesoVal)}</span>` : '';

                    // Oferta: si el precio "normal" (antes) es mayor al vigente, se muestra tachado con el % de ahorro
                    const currentPrice = Number(product.precio) || 0;
                    const normalPrice = Number(product.precioNormal) || 0;
                    const onOffer = normalPrice > currentPrice;
                    const savingsPct = onOffer ? Math.round((normalPrice - currentPrice) / normalPrice * 100) : 0;
                    const offerBadgeHtml = onOffer ? `<span class="offer-badge">−${savingsPct}%</span>` : '';
                    const priceHtml = onOffer
                        ? `<div class="product-price product-price-offer">
                               <span class="price-now">${formatPrice(currentPrice)}</span>
                               <span class="price-was">${formatPrice(normalPrice)}</span>
                               <span class="price-save">Ahorras ${savingsPct}%</span>
                           </div>`
                        : `<div class="product-price">${formatPrice(currentPrice)}</div>`;

                    const isTopPriority = renderedCount <= 4;
                    const loadingAttr = isTopPriority ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
                    htmlBuffer += `
                        <div class="product-card">
                            ${tagHtml}
                            ${offerBadgeHtml}
                            <img src="${product.imagen}" alt="${product.nombre}" class="product-img" ${loadingAttr} decoding="async" width="400" height="300" onerror="this.onerror=null;this.src='logo.jpeg'">
                            <div class="product-info">
                                <h4>${product.nombre}</h4>
                                ${pesoHtml}
                                <p class="product-desc">${product.descripcion || ''}</p>
                                ${priceHtml}
                                <div class="add-to-cart-group">
                                    <input type="number" class="qty-input" id="qty-${product.id}" value="1" min="1" max="99" aria-label="Cantidad">
                                    <button type="button" class="btn btn-primary btn-add" data-id="${product.id}">Agregar</button>
                                </div>
                            </div>
                        </div>
                    `;
                });
                
                htmlBuffer += `
                        </div>
                    </div>
                `;
            }
        }

        if (renderedCount === 0) {
            catalogContainer.innerHTML = '<p style="text-align:center; padding: 2rem; color: #888;">No hay productos disponibles por el momento.</p>';
            return;
        }

        catalogContainer.innerHTML = htmlBuffer;
    };

    // Delegación de eventos para agregar al carrito (más rápido y sin fugas de memoria)
    if (catalogContainer) {
        catalogContainer.addEventListener('click', (e) => {
            const targetBtn = e.target.closest('.btn-add');
            if (!targetBtn) return;
            
            const id = String(targetBtn.getAttribute('data-id'));
            const qtyInput = document.getElementById(`qty-${id}`);
            const qty = qtyInput ? (parseInt(qtyInput.value, 10) || 1) : 1;
            
            addToCart(id, qty);
            if (qtyInput) qtyInput.value = 1; // reset
            
            const originalText = targetBtn.textContent;
            targetBtn.textContent = '¡Agregado!';
            targetBtn.style.backgroundColor = '#25D366';
            targetBtn.style.borderColor = '#25D366';
            setTimeout(() => {
                targetBtn.textContent = originalText;
                targetBtn.style.backgroundColor = '';
                targetBtn.style.borderColor = '';
            }, 1000);
        });
    }

    // Lógica del Carrito
    const addToCart = (productId, quantity) => {
        const pIdStr = String(productId);
        const product = products.find(p => String(p.id) === pIdStr);
        if (!product) {
            console.error("Producto no encontrado en catálogo:", productId);
            return;
        }

        const existingItem = cart.find(item => String(item.id) === pIdStr);
        if (existingItem) {
            existingItem.quantity += quantity;
        } else {
            cart.push({ ...product, id: pIdStr, quantity });
        }

        // Evento GA4 add_to_cart para Google Tag Manager
        window.dataLayer.push({
            event: 'add_to_cart',
            ecommerce: {
                currency: 'CLP',
                value: (product.precio || 0) * quantity,
                items: [{
                    item_name: product.nombre,
                    price: product.precio || 0,
                    quantity: quantity
                }]
            }
        });

        saveCart();
        updateCartUI();
    };

    const removeFromCart = (productId) => {
        const pIdStr = String(productId);
        cart = cart.filter(item => String(item.id) !== pIdStr);
        saveCart();
        updateCartUI();
    };

    const saveCart = () => {
        localStorage.setItem('mtc_cart', JSON.stringify(cart));
    };

    // Peso del ítem en carrito: prioriza el dato vigente del catálogo (por si cambió en la App)
    const getCartItemPeso = (item) => {
        const current = products.find(p => String(p.id) === String(item.id));
        return getPeso(current) || getPeso(item);
    };

    const updateCartUI = () => {
        if (!cartItemsContainer || !cartTotalPrice || !cartCount) return;
        cartItemsContainer.innerHTML = '';
        let total = 0;
        let count = 0;

        if (cart.length === 0) {
            cartItemsContainer.innerHTML = '<p class="muted" style="text-align: center; padding: 2rem 0; color: #888;">Tu carrito está vacío.</p>';
        } else {
            cart.forEach(item => {
                const itemTotal = (item.precio || 0) * item.quantity;
                total += itemTotal;
                count += item.quantity;
                
                const itemDiv = document.createElement('div');
                itemDiv.className = 'cart-item';
                const itemPeso = getCartItemPeso(item);
                itemDiv.innerHTML = `
                    <div class="cart-item-info">
                        <h5>${item.nombre}${itemPeso ? ` <span class="cart-item-weight">(${escapeHtml(itemPeso)})</span>` : ''}</h5>
                        <p>${item.quantity}x ${formatPrice(item.precio)}</p>
                    </div>
                    <div style="display: flex; align-items: center;">
                        <span class="cart-item-price">${formatPrice(itemTotal)}</span>
                        <button type="button" class="cart-item-remove" data-id="${item.id}" title="Eliminar">&times;</button>
                    </div>
                `;
                cartItemsContainer.appendChild(itemDiv);
            });
            
            document.querySelectorAll('.cart-item-remove').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    const targetBtn = e.currentTarget || e.target.closest('.cart-item-remove');
                    const id = String(targetBtn.getAttribute('data-id'));
                    removeFromCart(id);
                });
            });
        }

        cartTotalPrice.textContent = formatPrice(total);
        cartCount.textContent = count;
    };

    const openCart = () => {
        if (!cartSidebar || !cartOverlay) return;
        setupMinDispatchDate();
        cartSidebar.classList.add('active');
        cartOverlay.classList.add('active');
        document.body.style.overflow = 'hidden';
    };

    const closeCart = () => {
        if (!cartSidebar || !cartOverlay) return;
        cartSidebar.classList.remove('active');
        cartOverlay.classList.remove('active');
        document.body.style.overflow = '';
    };

    // Funciones del Ticket de Pedido Confirmado (Stitch)
    const showOrderTicket = ({ orderNum, total, items, wspUrl, dateFormatted, notice, bankTransfer }) => {
        if (!ticketModal || !ticketOverlay) return;
        
        if (ticketOrderId) ticketOrderId.textContent = `#MTC-${orderNum}`;
        if (ticketOrderDate) ticketOrderDate.textContent = `Fecha: ${dateFormatted || 'Hoy'}`;
        if (ticketTotalVal) ticketTotalVal.textContent = formatPrice(total);
        if (ticketWspLink) ticketWspLink.href = wspUrl;
        if (ticketDeliveryText && notice) ticketDeliveryText.textContent = notice;
        if (ticketBankBox) ticketBankBox.hidden = !bankTransfer;
        
        if (ticketItemsList) {
            ticketItemsList.innerHTML = items.map(item => `
                <div class="ticket-item-row">
                    <span>${item.quantity}x ${escapeHtml(item.nombre)}</span>
                    <strong>${formatPrice((item.precio || 0) * item.quantity)}</strong>
                </div>
            `).join('');
        }
        
        ticketOverlay.classList.add('active');
        ticketModal.classList.add('active');
        document.body.style.overflow = 'hidden';
    };

    const closeTicket = () => {
        if (!ticketModal || !ticketOverlay) return;
        ticketModal.classList.remove('active');
        ticketOverlay.classList.remove('active');
        document.body.style.overflow = '';
    };

    if (closeTicketBtn) closeTicketBtn.addEventListener('click', closeTicket);
    if (btnCloseTicket) btnCloseTicket.addEventListener('click', closeTicket);
    if (ticketOverlay) ticketOverlay.addEventListener('click', closeTicket);

    if (openCartBtn) openCartBtn.addEventListener('click', openCart);
    if (closeCartBtn) closeCartBtn.addEventListener('click', closeCart);
    if (cartOverlay) cartOverlay.addEventListener('click', closeCart);

    // Método de pago: mostrar datos bancarios y botones de copiado
    if (inputPayment) inputPayment.addEventListener('change', () => updatePaymentUI());
    if (copyBankDataBtn) copyBankDataBtn.addEventListener('click', () => copyBankData(copyBankDataBtn));
    if (ticketCopyBankBtn) ticketCopyBankBtn.addEventListener('click', () => copyBankData(ticketCopyBankBtn));

    // Menú hamburguesa móvil
    const closeMobileMenu = () => {
        if (!navLinks || !menuToggle) return;
        navLinks.classList.remove('active');
        menuToggle.classList.remove('active');
        menuToggle.setAttribute('aria-expanded', 'false');
    };

    if (menuToggle) {
        menuToggle.addEventListener('click', () => {
            const isOpen = navLinks.classList.toggle('active');
            menuToggle.classList.toggle('active', isOpen);
            menuToggle.setAttribute('aria-expanded', String(isOpen));
        });
    }
    if (navLinks) {
        navLinks.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMobileMenu));
    }

    // --- Método de pago y datos de transferencia bancaria ---
    const BANK_DETAILS = [
        { label: 'Titular', value: 'Karina Valdes' },
        { label: 'RUT', value: '15.500.717-6' },
        { label: 'Banco', value: 'Banco de Chile' },
        { label: 'Tipo de Cuenta', value: 'Cuenta Vista' },
        { label: 'N° de Cuenta', value: '19-419-22417-73' },
        { label: 'Correo', value: 'karina.valdes.alfaro@gmail.com' }
    ];

    const PAYMENT_LABELS = {
        transferencia: 'Transferencia Bancaria (Pagar ahora)',
        contra_entrega: 'Pago contra entrega (Efectivo / Tarjeta / Transferencia al recibir)'
    };

    const getPaymentMethod = () => (inputPayment ? inputPayment.value.trim() : '');
    const isBankTransfer = () => getPaymentMethod() === 'transferencia';
    const getPaymentLabel = () => PAYMENT_LABELS[getPaymentMethod()] || '';

    // Muestra u oculta el recuadro de datos bancarios según el método elegido
    const updatePaymentUI = () => {
        if (bankTransferBox) bankTransferBox.hidden = !isBankTransfer();
    };

    const buildBankDataText = () => BANK_DETAILS.map(d => `${d.label}: ${d.value}`).join('\n');

    const copyBankData = async (btn) => {
        const text = buildBankDataText();
        try {
            await navigator.clipboard.writeText(text);
        } catch (err) {
            // Respaldo para navegadores sin Clipboard API o contextos no seguros
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (e) { /* sin acción */ }
            document.body.removeChild(ta);
        }
        if (btn) {
            if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', btn.textContent);
            btn.textContent = '¡Datos copiados!';
            setTimeout(() => { btn.textContent = btn.getAttribute('data-label'); }, 3000);
        }
    };

    // Checkout functions
    const validateForm = () => {
        if (cart.length === 0) {
            alert('El carrito está vacío. Agrega productos antes de enviar.');
            return false;
        }
        if (!inputCommune || !inputCommune.value.trim()) {
            alert('Por favor, selecciona tu comuna o zona de entrega.');
            return false;
        }
        if (!inputName.value.trim() || !inputLastname.value.trim() || !inputAddress.value.trim() || !inputDate.value.trim() || !inputPhone.value.trim()) {
            alert('Por favor, completa todos tus datos de entrega, incluyendo el teléfono.');
            return false;
        }
        if (inputPhone.value.trim().length < 8) {
            alert('Por favor, ingresa un número de teléfono válido.');
            return false;
        }
        if (!getPaymentMethod()) {
            alert('Por favor, selecciona tu método de pago.');
            return false;
        }
        return true;
    };

    const formatDisplayDate = (isoValue) => {
        const parts = (isoValue || '').split('-');
        return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoValue;
    };

    // Construye el registro del pedido (usado tanto en Firestore como en el ticket)
    const buildOrderData = () => {
        const zone = getDeliveryZone();
        return {
            cliente: {
                nombre: `${inputName.value.trim()} ${inputLastname.value.trim()}`,
                telefono: inputPhone.value.trim(),
                comuna: zone ? zone.comuna : '',
                direccion: inputAddress.value.trim()
            },
            fecha_deseada: inputDate.value.trim(),
            productos: cart.map(item => ({
                id: item.id,
                nombre: item.nombre,
                peso: getCartItemPeso(item),
                precio: item.precio,
                cantidad: item.quantity,
                subtotal: (item.precio || 0) * item.quantity
            })),
            total: cart.reduce((acc, item) => acc + ((item.precio || 0) * item.quantity), 0),
            metodo_pago: getPaymentMethod(),
            aviso_despacho: zone ? zone.notice : '',
            estado: "Pendiente",
            origen: "Web",
            fecha_creacion: serverTimestamp()
        };
    };

    const buildOrderText = () => {
        let text = `Hola Mi Tierra Colorada, quiero realizar el siguiente pedido:\n\n`;
        let total = 0;
        
        cart.forEach(item => {
            const itemTotal = (item.precio || 0) * item.quantity;
            total += itemTotal;
            const itemPeso = getCartItemPeso(item);
            text += `- ${item.quantity}x ${item.nombre}${itemPeso ? ` [${itemPeso}]` : ''} (${formatPrice(itemTotal)})\n`;
        });

        const zone = getDeliveryZone();
        const dateFormatted = formatDisplayDate(inputDate.value);

        text += `\n*Total:* ${formatPrice(total)}\n`;
        text += `*Nombre:* ${inputName.value.trim()} ${inputLastname.value.trim()}\n`;
        text += `*Teléfono:* ${inputPhone.value.trim()}\n`;
        text += `*Comuna / Zona:* ${zone ? zone.label : ''}\n`;
        text += `*Dirección / Punto de encuentro:* ${inputAddress.value.trim()}\n`;
        text += `*Fecha solicitada:* ${dateFormatted}\n`;
        text += `*Método de pago:* ${getPaymentLabel()}\n\n`;
        if (zone) text += `_${zone.notice}_`;
        if (isBankTransfer()) text += `\n\nAdjunto comprobante de transferencia a nombre de Karina Valdes.`;

        return text;
    };

    if (cartForm) {
        cartForm.addEventListener('submit', (e) => {
            e.preventDefault();
            if (!validateForm()) return;

            // 1) Construir mensaje y URL de WhatsApp de forma SÍNCRONA (mismo gesto del usuario)
            const text = encodeURIComponent(buildOrderText());
            const phone = '56978521748';
            const wspUrl = `https://wa.me/${phone}?text=${text}`;

            // 1.1) Registrar la conversión (lead) en el dataLayer antes de abrir WhatsApp
            const leadTotal = cart.reduce((acc, item) => acc + ((item.precio || 0) * item.quantity), 0);
            const leadZone = getDeliveryZone();
            window.dataLayer.push({
                event: 'generate_lead',
                currency: 'CLP',
                value: leadTotal,
                delivery_zone: leadZone ? leadZone.comuna : ''
            });

            // 2) Abrir WhatsApp INMEDIATAMENTE, antes de esperar a Firestore.
            //    Fallback a navegación directa si el navegador bloquea la ventana emergente.
            const wspWindow = window.open(wspUrl, '_blank', 'noopener,noreferrer');
            if (!wspWindow || wspWindow.closed || typeof wspWindow.closed === 'undefined') {
                window.location.href = wspUrl;
            }

            // 3) Snapshot para el ticket de confirmación (antes de vaciar el carro)
            const itemsSnapshot = [...cart];
            const zone = getDeliveryZone();
            const orderData = buildOrderData();
            const totalSnapshot = orderData.total;
            const dateFormatted = formatDisplayDate(inputDate.value);
            const bankTransfer = isBankTransfer();
            const orderNum = Math.floor(1000 + Math.random() * 9000);

            // 4) Guardar en Firestore en SEGUNDO PLANO. Nunca bloquea ni alerta:
            //    el pedido ya salió por WhatsApp, así que un fallo aquí no debe detener al cliente.
            addDoc(collection(db, "pedidos_web"), orderData).catch((err) => {
                console.warn("No se pudo registrar el pedido en Firestore (el pedido ya se envió por WhatsApp):", err);
            });

            // 5) Desocupar el carro y limpiar el formulario
            cart = [];
            saveCart();
            updateCartUI();

            if (cartForm) cartForm.reset();
            if (inputPhone) inputPhone.value = '+56 ';
            updatePaymentUI();
            setupMinDispatchDate();
            updateDeliveryFeedback();
            closeCart();

            // 6) Mostrar el Ticket de Pedido Confirmado (Stitch)
            showOrderTicket({
                orderNum,
                total: totalSnapshot,
                items: itemsSnapshot,
                wspUrl,
                dateFormatted,
                notice: zone ? zone.notice : '',
                bankTransfer
            });
        });
    }

    // Iniciar app
    init();
});