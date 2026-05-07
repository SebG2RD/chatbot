/**
 * OUTIL 1: CALCULATRICE
 * Description: Effectue une opération mathématique simple
 * Paramètres: a (nombre), b (nombre), operation (string)
 */
function calculator(a, b, operation) {
    if (operation === 'addition') {
        return a + b;
    }
    if (operation === 'soustraction') {
        return a - b;
    }
    if (operation === 'multiplication') {
        return a * b;
    }
    if (operation === 'division') {
        return b !== 0 ? a / b : "Division impossible";
    }
    return "Opération non reconnue";
}

/**
 * OUTIL 2: MÉTÉO SIMULÉE
 * Description: Récupère les informations météorologiques simulées pour une ville
 * Paramètres: city (string) - nom de la ville
 */
function getWeather(city) {
    // Données météorologiques simulées pour différentes villes
    const weatherDatabase = {
        'paris': {
            city: 'Paris',
            temperature: 18,
            humidity: 65,
            condition: 'Partiellement nuageux',
            wind: 12,
            forecast: 'Beau temps prévu pour les prochains jours'
        },
        'lyon': {
            city: 'Lyon',
            temperature: 16,
            humidity: 72,
            condition: 'Nuageux',
            wind: 15,
            forecast: 'Risque de pluie en fin d\'après-midi'
        },
        'marseille': {
            city: 'Marseille',
            temperature: 22,
            humidity: 58,
            condition: 'Ensoleillé',
            wind: 8,
            forecast: 'Excellentes conditions météorologiques'
        },
        'bordeaux': {
            city: 'Bordeaux',
            temperature: 19,
            humidity: 68,
            condition: 'Couvert',
            wind: 10,
            forecast: 'Peu de changement attendu'
        }
    };

    const cityKey = city.toLowerCase();
    
    if (weatherDatabase[cityKey]) {
        return weatherDatabase[cityKey];
    } else {
        return {
            city: city,
            error: `Données météorologiques non disponibles pour ${city}`,
            availableCities: Object.keys(weatherDatabase).map(c => weatherDatabase[c].city)
        };
    }
}

/**
 * Définition des outils disponibles pour l'assistant
 * Utilisée pour configurer les capacités de Tool Use
 */
const toolsDefinitions = [
    {
        name: 'calculator',
        description: 'Effectue une opération mathématique simple (addition, soustraction, multiplication, division)',
        parameters: {
            type: 'object',
            properties: {
                a: {
                    type: 'number',
                    description: 'Premier nombre'
                },
                b: {
                    type: 'number',
                    description: 'Deuxième nombre'
                },
                operation: {
                    type: 'string',
                    enum: ['addition', 'soustraction', 'multiplication', 'division'],
                    description: 'L\'opération à effectuer'
                }
            },
            required: ['a', 'b', 'operation']
        }
    },
    {
        name: 'getWeather',
        description: 'Récupère les informations météorologiques actuelles pour une ville',
        parameters: {
            type: 'object',
            properties: {
                city: {
                    type: 'string',
                    description: 'Nom de la ville (Paris, Lyon, Marseille, Bordeaux)'
                }
            },
            required: ['city']
        }
    }
];

/**
 * Fonction pour exécuter un outil demandé par l'assistant
 */
function executeToolCall(toolName, params) {
    switch(toolName) {
        case 'calculator':
            return calculator(params.a, params.b, params.operation);
        case 'getWeather':
            return getWeather(params.city);
        default:
            return { error: `Outil '${toolName}' non reconnu` };
    }
}

// Export des fonctions et définitions
module.exports = {
    calculator,
    getWeather,
    toolsDefinitions,
    executeToolCall
};
