import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sourceGuaranteeDays} from '../backend/services/translationContext.js';

test('source guarantee recognition includes Polish headings and trial paragraphs',()=>{
 assert.equal(sourceGuaranteeDays('60-dniowa gwarancja: „Twoje nogi – albo zwrot pieniędzy”'),60);
 assert.equal(sourceGuaranteeDays('Wypróbuj produkt przez pełne 60 dni.'),60);
 assert.equal(sourceGuaranteeDays('<strong>Testuj produkt przez 60 dni</strong>'),60);
 assert.equal(sourceGuaranteeDays('60 dni gwarancji zwrotu pieniędzy'),60);
 assert.equal(sourceGuaranteeDays('Gwarancja 60 dni bez ryzyka'),60);
 assert.equal(sourceGuaranteeDays('Garanzia di rimborso entro 60 giorni'),60);
 assert.equal(sourceGuaranteeDays('30 days money-back guarantee'),30);
});
test('treatment and delivery periods never become guarantee overrides',()=>{
 assert.equal(sourceGuaranteeDays('Widoczne ukojenie w 7 dni'),undefined);
 assert.equal(sourceGuaranteeDays('Delivery within 5 days'),undefined);
 assert.equal(sourceGuaranteeDays('Try for 7 days, refund guarantee 60 days'),undefined);
});

test('the source refund period cannot undo the approved store guarantee',async()=>{
 const {approvedGuaranteeTranslation}=await import('../backend/services/translationContext.js');
 assert.equal(approvedGuaranteeTranslation('Garantie de remboursement de 60 jours','Geld-teruggarantie van 90 dagen'),'Geld-teruggarantie van 90 dagen');
 assert.equal(approvedGuaranteeTranslation('Garantie de remboursement de 60 jours','Geld-teruggarantie van 60 dagen'),'Geld-teruggarantie van 90 dagen');
 assert.equal(approvedGuaranteeTranslation('Delivery within 5 days','Levering binnen 5 dagen'),'Levering binnen 5 dagen');
 assert.equal(approvedGuaranteeTranslation('Try for 7 days, refund guarantee 60 days','Probeer het 7 dagen, garantie 60 dagen'),'Probeer het 7 dagen, garantie 60 dagen');
});
