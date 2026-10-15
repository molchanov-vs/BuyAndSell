import {loadEnvFile} from '../server/platform/env.js';
import {openDatabase,migrateDatabase} from '@decisionlab/platform';
loadEnvFile();
const db=await openDatabase();
try{await migrateDatabase(db);console.log('DecisionLab platform migrations applied.');}finally{await db.close();}
