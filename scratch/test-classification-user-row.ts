import { classifyCatalogItem } from '../lib/catalog-service';

const result = classifyCatalogItem(
    "INS630 3P 630 A, Standard version with black rotary handle, 3 poles",
    "31114",
    "Switchboard",
    "Switches > Isolator > 3P",
    "",
    "Schneider Electric"
);

console.log("Classification result for user example row:");
console.log(JSON.stringify(result, null, 2));

const cbResult = classifyCatalogItem(
    "Compact NSX100N circuit breaker",
    "C10N3",
    "Switchboard",
    "Circuit Breakers > MCCB > 50kA FRAME",
    "",
    "Schneider Electric"
);

console.log("\nClassification result for Circuit Breaker row:");
console.log(JSON.stringify(cbResult, null, 2));
