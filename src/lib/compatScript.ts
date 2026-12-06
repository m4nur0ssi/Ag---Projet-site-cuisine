/*
 * Rattrapage pour les vieux appareils (tablettes Android restées sur un Chrome
 * ancien, iPhone/iPad d'avant iOS 15, Windows 7/8 sur Chrome 109 ou Edge ancien).
 *
 * Posé en TÊTE de page, avant tout JavaScript du site, en ES5 pur (aucun `=>`,
 * `let`, `?.`) : un script qui ne se lit pas sur le vieux navigateur ne
 * rattraperait rien. Deux rôles :
 *
 *  1. Combler les fonctions récentes que le code appelle sans les tester
 *     (AbortSignal.timeout, crypto.randomUUID, structuredClone, Array.at,
 *     String.replaceAll, Object.hasOwn, findLast, requestIdleCallback…). Sans
 *     elles, la première erreur casse l'écran entier.
 *
 *  2. Reconnaître un appareil limité et poser `data-lite` sur <html>. Les
 *     feuilles de style en tirent un mode allégé (voir globals.css) : plus de
 *     flou d'arrière-plan, qui fait ramer les GPU anciens.
 */
export const COMPAT_SCRIPT = `
(function () {
    try {
        var w = window, d = document, P;
        function def(obj, name, fn) {
            if (obj && !obj[name]) {
                try { Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true }); } catch (e) {}
            }
        }

        /* Tableaux et chaînes */
        P = Array.prototype;
        def(P, 'at', function (n) { n = Math.trunc(n) || 0; if (n < 0) n += this.length; return this[n]; });
        def(P, 'findLast', function (f, t) { for (var i = this.length - 1; i >= 0; i--) { if (f.call(t, this[i], i, this)) return this[i]; } });
        def(P, 'findLastIndex', function (f, t) { for (var i = this.length - 1; i >= 0; i--) { if (f.call(t, this[i], i, this)) return i; } return -1; });
        def(P, 'flat', function (depth) {
            depth = depth === undefined ? 1 : depth;
            var out = [];
            (function go(a, dp) { for (var i = 0; i < a.length; i++) { if (Array.isArray(a[i]) && dp > 0) go(a[i], dp - 1); else out.push(a[i]); } })(this, depth);
            return out;
        });
        def(P, 'flatMap', function (f, t) { return P.map.call(this, f, t).flat(1); });
        def(P, 'includes', function (x, from) { return P.indexOf.call(this, x, from) !== -1 || (x !== x && P.some.call(this, function (v) { return v !== v; })); });
        def(String.prototype, 'at', function (n) { n = Math.trunc(n) || 0; if (n < 0) n += this.length; return n < 0 || n >= this.length ? undefined : this.charAt(n); });
        def(String.prototype, 'replaceAll', function (a, b) {
            if (a instanceof RegExp) return this.replace(a, b);
            return this.split(a).join(typeof b === 'function' ? b() : b);
        });
        def(String.prototype, 'trimStart', String.prototype.trimLeft);
        def(String.prototype, 'trimEnd', String.prototype.trimRight);

        /* Objets */
        def(Object, 'hasOwn', function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
        def(Object, 'fromEntries', function (it) { var o = {}; for (var e of it) o[e[0]] = e[1]; return o; });
        def(w, 'structuredClone', function (v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); });

        /* Réseau et temps */
        if (w.AbortSignal && !w.AbortSignal.timeout) {
            w.AbortSignal.timeout = function (ms) {
                var c = new AbortController();
                setTimeout(function () { c.abort(); }, ms);
                return c.signal;
            };
        }
        if (!w.requestIdleCallback) {
            w.requestIdleCallback = function (cb) {
                var t = Date.now();
                return setTimeout(function () { cb({ didTimeout: false, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - t)); } }); }, 1);
            };
            w.cancelIdleCallback = function (id) { clearTimeout(id); };
        }

        /* Identifiants */
        if (w.crypto && !w.crypto.randomUUID) {
            w.crypto.randomUUID = function () {
                var b = new Uint8Array(16);
                (w.crypto.getRandomValues ? w.crypto.getRandomValues(b) : b.forEach(function (_, i) { b[i] = Math.random() * 256; }));
                b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
                var h = [];
                for (var i = 0; i < 16; i++) h.push((b[i] + 256).toString(16).slice(1));
                return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10).join('');
            };
        }

        /* Appareil limité ? Trois signes, un seul suffit :
           - pas de « dvh » (Chrome < 108, Safari < 15.4) : appareil ancien ;
           - peu de mémoire (≤ 2 Go) ou deux cœurs au plus ;
           - mode économie de données demandé. */
        var lite = false;
        try { lite = !(w.CSS && CSS.supports && CSS.supports('height', '1dvh')); } catch (e) { lite = true; }
        var n = w.navigator || {};
        if ((n.deviceMemory && n.deviceMemory <= 2) || (n.hardwareConcurrency && n.hardwareConcurrency <= 2)) lite = true;
        if (n.connection && n.connection.saveData) lite = true;
        if (lite) d.documentElement.setAttribute('data-lite', '1');
    } catch (e) {}
})();
`;
