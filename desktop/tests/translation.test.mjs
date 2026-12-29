import test from "node:test";
import assert from "node:assert/strict";
import {splitTranslatable} from "../src/translation-query.ts";
test("French descriptions and exclusion text",()=>{
  assert.deepEqual(splitTranslatable(" un vélo rouge "),{prefix:"",text:"un vélo rouge",translate:true});
  assert.equal(splitTranslatable("personnes").translate,true);
});
test("leave image references and URLs alone",()=>{
  for (const s of ["C:\\Photos\\a.jpg","\\\\NAS\\photos\\a.jpg","./photo.jpg","file:///tmp/a.jpg","https://example.com/image.jpg","un vélo https://example.com/image.jpg",""]) assert.equal(splitTranslatable(s).translate,false,s);
});
test("preserve weighted queries",()=>{
  assert.deepEqual(splitTranslatable("1.5:vélo"),{prefix:"1.5:",text:"vélo",translate:true});
  assert.equal(splitTranslatable("2:C:\\photos\\image.jpg").translate,false);
});
