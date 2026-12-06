// Map registry. Add a map: create a definition module (see test.js for every hook) and list it here.
import test from './test.js';
import brands from './brandsHatch.js';
import spa from './spa.js';
import kart from './kart.js';
import city from './city.js';
import sandown from './sandown.js';
import barcelona from './barcelona.js';
import dunes from './dunes.js';
import bigcross from './bigcross.js';
import rockies from './rockies.js';

export const MAPS = { [test.id]: test, [brands.id]: brands, [spa.id]: spa, [kart.id]: kart, [city.id]: city, [sandown.id]: sandown, [barcelona.id]: barcelona, [dunes.id]: dunes, [bigcross.id]: bigcross, [rockies.id]: rockies };
export const DEFAULT_MAP = 'bramley';
