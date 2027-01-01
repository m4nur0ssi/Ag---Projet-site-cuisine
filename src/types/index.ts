export interface Recipe {
    id: string;
    title: string;
    description: string;
    image: string;
    category: 'aperitifs' | 'entrees' | 'plats' | 'accompagnements' | 'desserts' | 'patisserie' | 'restaurant' | 'vegetarien' | 'glaces' | 'rafraichissements' | 'cocktails' | 'boissons' | 'facile' | 'boulangerie' | 'sauces' | 'petit-dejeuner' | 'voila-lete' | 'cest-lhiver';

    difficulty: 'facile' | 'moyen' | 'difficile';
    prepTime: number; // minutes
    cookTime: number; // minutes
    servings: number;
    videoHtml?: string;
    tiktokHandle?: string;      // @pseudo du créateur (sans @), clé vers influencers.json
    tiktokAuthorUrl?: string;   // lien direct vers la page TikTok du créateur
    ingredients: Ingredient[];
    steps: string[];
    tags?: string[]; // Tags/mots-clés WordPress
    isFeatured?: boolean;
    isFavorite?: boolean;
    isVoted?: boolean;
    votes?: number;
    address?: string;
    website?: string;
    reviews?: any[];
    restaurant?: RestaurantInfo;
}

// Fiche restaurant ("Comme au resto") — infos réelles vérifiées.
export interface RestaurantInfo {
    name?: string;                 // vrai nom du lieu — prime sur le titre WordPress,
                                   // qui reprend la légende TikTok tronquée
    subType?: 'brasserie' | 'italien' | 'asiatique' | 'gastro' | 'salon-de-the';
    priceLevel?: 1 | 2 | 3;        // € / €€ / €€€ (indice The Fork / usage)
    parking?: boolean;             // stationnement facile à proximité
    terrace?: boolean;             // terrasse
    rating?: number;               // note moyenne (ex : 4.4)
    reviewsCount?: number;         // nombre d'avis (TripAdvisor)
    tripAdvisorUrl?: string;       // lien vers la fiche TripAdvisor
    website?: string;              // site officiel du restaurant
    hours?: string;                // horaires (texte)
    address?: string;              // vraie adresse
    phone?: string;                // numéro de téléphone
    photos?: string[];             // galerie de photos du restaurant
    mapsUrl?: string;              // lien Google Maps du lieu (Google Places)
    blurb?: string;                // présentation manuelle du resto (prime sur le contenu WP au sync)
    cover?: number;                // n° (1-based) de la photo mise en avant (carte + grande photo fiche). Défaut 1.
    // Chaîne / plusieurs adresses : chaque branche listée sur la fiche (bouton Maps par adresse).
    locations?: { name?: string; address: string; phone?: string }[];
    mapsQuery?: string;            // requête « nom + ville » pour le bouton « toutes les adresses » (choix natif dans Maps)
}


export interface Ingredient {
    name: string;
    quantity: string;
    image?: string; // URL de la photo de l'ingrédient
    checked?: boolean;
}

export interface Category {
    id: string;
    name: string;
    icon: string;
    color: string;
}

export interface UserProfile {
    name: string;
    level: number;
    title: string;
    avatar: string;
    stats: {
        recipesMastered: number;
        aperitifsPrepared: number; // Renommé de potionsBrewed
        favorites: number;
    };
    badges: Badge[];
    recentActivity: RecentActivity[];
}

export interface Badge {
    id: string;
    name: string;
    icon: string;
    unlocked: boolean;
}

export interface RecentActivity {
    recipeId: string;
    recipeName: string;
    image: string;
    completedAt: string;
}
