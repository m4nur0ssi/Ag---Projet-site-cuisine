/**
 * La consigne de la photo d'une recette à soi (route `/api/image-recette`).
 * Mêmes principes que `scripts/generate-recipe-images.js` : voir AGENTS.md.
 */
import sharp from 'sharp';

/** Tirage stable : une même recette garde la même table si on la refait. */
function tirage<T>(liste: T[], graine: string, sel: number): T {
    let h = sel;
    for (const c of graine) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return liste[h % liste.length];
}

const TABLES = [
    'a weathered light oak table', 'a pale travertine stone counter', 'a white linen tablecloth with soft folds',
    'a dark walnut table', 'a blue-grey zellige tiled counter', 'a rustic scrubbed pine table', 'a terracotta tiled surface',
];
const VAISSELLES = [
    'a speckled stoneware plate in sage green', 'a shallow terracotta dish', 'an oval enamelled cast-iron dish in deep blue',
    'a hand-thrown matte charcoal bowl', 'a cream ceramic plate with a rough edge', 'a vintage floral porcelain plate',
    'a rectangular white baking dish', 'a wooden serving board', 'a mustard-yellow glazed bowl',
];
const DECORS = [
    'a home kitchen softly blurred in the background, with a window and daylight',
    'a set dining table around it, with a carafe of water, glasses and linen napkins',
    'a kitchen counter with a few of the raw ingredients, a wooden spoon and a folded tea towel',
];

export async function decrireVignette(source: string): Promise<string> {
    try {
        // Téléchargée ici puis transmise en clair : le CDN de TikTok refuse
        // souvent les serveurs d'OpenAI, pas les nôtres.
        const img = await fetch(source, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.tiktok.com/' } });
        if (!img.ok) return '';
        const jpeg = await sharp(Buffer.from(await img.arrayBuffer())).resize(768, 768, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
        const url = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
            body: JSON.stringify({
                model: 'gpt-4.1-mini',
                max_tokens: 220,
                messages: [{
                    role: 'user',
                    content: [
                        {
                            type: 'text',
                            text: 'This is a frame from a cooking video. Describe ONLY the finished dish as it is served: the food, its colours and textures, how it is plated, and the plate, bowl or dish it sits in (shape, colour, material). One short English paragraph. Ignore people, hands, text and logos. If no food is visible, answer "none".',
                        },
                        { type: 'image_url', image_url: { url, detail: 'low' } },
                    ],
                }],
            }),
        });
        if (!res.ok) return '';
        const t = String((await res.json())?.choices?.[0]?.message?.content || '').trim();
        return /^none\b/i.test(t) ? '' : t;
    } catch {
        return '';
    }
}

export function consignePhoto(r: any, id: string, plat: string): string {
    const ingredients = (r.ingredients || []).map((i: any) => i?.name).filter(Boolean).slice(0, 8).join(', ');
    const boisson = /cocktail|smoothie|boisson|limonade|jus |milkshake|latte/i.test(`${r.title} ${(r.tags || []).join(' ')}`);
    return [
        'Usage: main portrait 3:4 photo of a recipe card on a cooking website.',
        boisson
            ? `Straight-on beverage photography: a filled glass of ${r.title}, garnish on the rim, natural colours.`
            : `Realistic editorial food photograph taken from above or near-overhead: ${r.title}${plat ? ` — ${plat}` : ''}.`,
        boisson ? '' : 'The dish is already served, one portion taken, a spoon or fork resting nearby.',
        ingredients ? `The dish is made of: ${ingredients}.` : '',
        boisson ? '' : `Around it: ${tirage(DECORS, id, 97)}.`,
        `Surface: ${tirage(TABLES, id, 7)}. Tableware: ${plat ? 'the servingware described above' : tirage(VAISSELLES, id, 13)}.`,
        'Strong tonal separation between the food and the surface beneath it. Soft natural daylight.',
        'STRICTLY NO text, NO letters, NO words, NO labels, NO logos, NO packaging, NO hands, NO people, NO watermark.',
        'NO books, NO phones, NO candles, NO flowers in vases.',
    ].filter(Boolean).join(' ');
}

