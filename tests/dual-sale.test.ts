import {afterEach,describe,expect,it} from 'vitest';
import {SqliteD1Adapter} from '../src/server/db/sqlite-local';
import {seedDatabase} from '../src/server/seed';
import {validateAndPrepareOrderLines} from '../src/server/services/inventory';
import {createApp} from '../src/server/app';
import {signJwt} from '../src/server/security/crypto';

let db:SqliteD1Adapter;
afterEach(()=>{try{db?.close()}catch{}});
async function setup(){
 db=new SqliteD1Adapter(':memory:');
 db.execMigrations('./migrations');
 await seedDatabase(db,{});
 const t=await db.prepare("SELECT id FROM tenants WHERE slug='verde-vivo'").first<any>();
 const p=await db.prepare("SELECT id FROM products WHERE tenant_id=? AND name='Tomate italiano'").bind(t.id).first<any>();
 await db.prepare("UPDATE products SET price_cents=980,unit_price_cents=230,unit_weight_grams=160,physical_qty=2000,reserved_qty=0 WHERE id=? AND tenant_id=?").bind(p.id,t.id).run();
 return {tenantId:t.id,productId:p.id};
}

describe('venda por kg e unidade',()=>{
 it('usa dois preços e desconta unidades em gramas do mesmo estoque',async()=>{
  const {tenantId,productId}=await setup();
  const prepared=await validateAndPrepareOrderLines(db,tenantId,[
   {product_id:productId,purchase_mode:'unit',quantity:2},
   {product_id:productId,purchase_mode:'weight',quantity:500},
  ]);
  expect(prepared.subtotalCents).toBe(950);
  expect(prepared.lines.map(x=>[x.sale_mode,x.stock_deducted_qty,x.quantity_display])).toEqual([
   ['unit',320,'2 un'],['weight',500,'500 g']
  ]);
  const media:any={async putObject(){throw Error('unused')},async getObject(){return null}};
  const app=createApp({db,media,jwtSecret:'test-secret'.repeat(4),crmApiKey:'test',appEnv:'test',evolution:{}});
  const response=await app.fetch(new Request('http://local/api/store/verde-vivo/orders',{
   method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({customerName:'Compra mista',phone:'73999990178',street:'Rua A',number:'4',
     neighborhood:'Centro',paymentMethod:'cash',whatsappOptIn:false,
     items:[{productId,purchaseMode:'unit',quantity:2},{productId,purchaseMode:'weight',quantity:500}]})
  }));
  expect(response.status).toBe(201);
  expect((await response.json() as any).order.subtotalCents).toBe(950);
  const state=await db.prepare('SELECT physical_qty,reserved_qty FROM products WHERE id=?').bind(productId).first<any>();
  expect(state).toEqual({physical_qty:2000,reserved_qty:820});
 });
 it('não permite modalidade não habilitada',async()=>{
  const {tenantId,productId}=await setup();
  await db.prepare('UPDATE products SET unit_price_cents=NULL,unit_weight_grams=NULL WHERE id=?').bind(productId).run();
  await expect(validateAndPrepareOrderLines(db,tenantId,[{product_id:productId,purchase_mode:'unit',quantity:1}])).rejects.toThrow(/forma de venda/);
 });
 it('permite que o proprietário habilite e desabilite o preço por unidade sem afetar outras lojas',async()=>{
  const {tenantId}=await setup();
  const owner=await db.prepare("SELECT id,name,email,role FROM users WHERE tenant_id=? AND role='owner' LIMIT 1").bind(tenantId).first<any>();
  const token=await signJwt({sub:owner.id,name:owner.name,email:owner.email,role:'owner',tenantId},'test-secret'.repeat(4));
  const media:any={async putObject(){throw Error('unused')},async getObject(){return null}};
  const app=createApp({db,media,jwtSecret:'test-secret'.repeat(4),crmApiKey:'test',appEnv:'test',evolution:{}});
  const url='http://local/api/admin/products';
  const create=await app.fetch(new Request(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({
   name:'Tomate especial',saleMode:'dual',priceCents:1090,unitPriceCents:220,unitWeightGrams:180,stockQty:1800,minQty:100,stepQty:50
  })}));
  expect(create.status).toBe(201);
  const {id}=await create.json() as any;
  const listing:any=await (await app.fetch(new Request('http://local/api/store/verde-vivo'))).json();
  expect(listing.products.find((x:any)=>x.id===id)).toMatchObject({sale_mode:'weight',unit_price_cents:220,unit_weight_grams:180});
  const other:any=await (await app.fetch(new Request('http://local/api/store/sabor-da-terra'))).json();
  expect(other.products.some((x:any)=>x.id===id)).toBe(false);
  const patch=await app.fetch(new Request(url+'/'+id,{method:'PATCH',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({saleMode:'weight',unitPriceCents:null,unitWeightGrams:null})}));
  expect(patch.status).toBe(200);
  const changed=await db.prepare('SELECT unit_price_cents,unit_weight_grams FROM products WHERE id=?').bind(id).first<any>();
  expect(changed).toEqual({unit_price_cents:null,unit_weight_grams:null});
 });

 it('modo Pizzaria permite pizzas personalizáveis e bebidas por unidade mesmo sem habilitar os modos genéricos',async()=>{
  const {tenantId}=await setup();
  await db.prepare("UPDATE tenants SET sale_modes_json='[\"pizzeria\"]' WHERE id=?").bind(tenantId).run();
  const owner=await db.prepare("SELECT id,name,email,role FROM users WHERE tenant_id=? AND role='owner' LIMIT 1").bind(tenantId).first<any>();
  const token=await signJwt({sub:owner.id,name:owner.name,email:owner.email,role:'owner',tenantId},'test-secret'.repeat(4));
  const media:any={async putObject(){throw Error('unused')},async getObject(){return null}};
  const app=createApp({db,media,jwtSecret:'test-secret'.repeat(4),crmApiKey:'test',appEnv:'test',evolution:{}});
  const headers={'content-type':'application/json',authorization:'Bearer '+token};
  const pizzaConfig={allowNotes:true,groups:[
   {id:'size',name:'Tamanho',min:1,max:1,priceMode:'final',options:[
    {id:'small',name:'Pequena',priceCents:2590,active:true},
    {id:'large',name:'Grande',priceCents:3590,active:true}]},
   {id:'flavors',name:'Sabores (até 2)',min:1,max:2,options:[
    {id:'marguerita',name:'Marguerita',priceCents:0,active:true},
    {id:'calabresa',name:'Calabresa',priceCents:0,active:true}]},
   {id:'extras',name:'Adicionais',min:0,max:1,options:[
    {id:'bacon',name:'Bacon',priceCents:500,active:true}]}
  ]};
  const pizza=await app.fetch(new Request('http://local/api/admin/products',{method:'POST',headers,body:JSON.stringify({
   name:'Pizza meio a meio',saleMode:'custom',priceCents:2590,stockQty:20,customConfig:pizzaConfig
  })}));
  expect(pizza.status).toBe(201);
  const pizzaId=(await pizza.json() as any).id;
  const drink=await app.fetch(new Request('http://local/api/admin/products',{method:'POST',headers,body:JSON.stringify({
   name:'Refrigerante lata',saleMode:'unit',priceCents:600,stockQty:30
  })}));
  expect(drink.status).toBe(201);
  const salesModes=await app.fetch(new Request('http://local/api/admin/sales-modes',{headers}));
  expect((await salesModes.json() as any).saleModes).toEqual(['pizzeria']);
  const order=await app.fetch(new Request('http://local/api/store/verde-vivo/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
   customerName:'Cliente Pizzaria',phone:'73999990179',street:'Rua A',number:'4',neighborhood:'Centro',
   paymentMethod:'cash',whatsappOptIn:false,
   items:[{productId:pizzaId,quantity:1,customization:{optionIds:['large','marguerita','calabresa'],note:'Cortar em 8 pedaços'}},{productId:(await drink.json() as any).id,quantity:2,purchaseMode:'unit'}]
  })}));
  expect(order.status).toBe(201);
  const orderId=(await order.json() as any).order.id;
  const lines=(await db.prepare('SELECT product_name_snapshot,quantity_display,line_total_cents,customization_snapshot FROM order_items WHERE order_id=? ORDER BY rowid').bind(orderId).all<any>()).results;
  expect(lines[0]).toMatchObject({product_name_snapshot:'Pizza meio a meio',quantity_display:'1 un',line_total_cents:3590});
  expect(lines[0].customization_snapshot).toContain('Sabores (até 2): Marguerita, Calabresa');
  expect(lines[1]).toMatchObject({product_name_snapshot:'Refrigerante lata',quantity_display:'2 un',line_total_cents:1200});
 });

});


describe('rótulos do catálogo por modalidade de venda',()=>{
 it('normaliza unidade mesmo se o cadastro enviar kg e preserva o estoque numérico',async()=>{
  const {tenantId}=await setup();
  const owner=await db.prepare("SELECT id,name,email,role FROM users WHERE tenant_id=? AND role='owner' LIMIT 1").bind(tenantId).first<any>();
  const token=await signJwt({sub:owner.id,name:owner.name,email:owner.email,role:'owner',tenantId},'test-secret'.repeat(4));
  const media:any={async putObject(){throw Error('unused')},async getObject(){return null}};
  const app=createApp({db,media,jwtSecret:'test-secret'.repeat(4),crmApiKey:'test',appEnv:'test',evolution:{}});
  const headers={'content-type':'application/json',authorization:'Bearer '+token};
  const url='http://local/api/admin/products';
  const response=await app.fetch(new Request(url,{method:'POST',headers,body:JSON.stringify({name:'Tablete branco 100 g',saleMode:'unit',unitLabel:'kg',priceCents:2350,stockQty:10,minQty:1,stepQty:1,disableAutoImage:true})}));
  expect(response.status).toBe(201);
  const {id}=await response.json() as any;
  const patch=await app.fetch(new Request(url+'/'+id,{method:'PATCH',headers,body:JSON.stringify({unitLabel:'kg'})}));
  expect(patch.status).toBe(200);
  const list=await (await app.fetch(new Request(url,{headers}))).json() as any;
  expect(list.products.find((p:any)=>p.id===id)).toMatchObject({sale_mode:'unit',unit_label:'un',price_cents:2350,physical_qty:10,available_internal:10});
  const lines=await validateAndPrepareOrderLines(db,tenantId,[{product_id:id,purchase_mode:'unit',quantity:1}]);
  expect(lines.lines[0]).toMatchObject({quantity_display:'1 un',stock_deducted_qty:1,line_total_cents:2350});
 });
 it('migra somente rótulos de peso indevidos sem alterar quantidades ou preços',async()=>{
  const {tenantId,productId}=await setup();
  await db.prepare("UPDATE products SET sale_mode='unit',unit_label='kg',physical_qty=10,reserved_qty=2,price_cents=2350 WHERE id=?").bind(productId).run();
  const {readFileSync}=await import('node:fs');
  const sql=readFileSync('migrations/0030_fix_unit_catalog_labels.sql','utf8');
  await db.prepare(sql).run();
  expect(await db.prepare('SELECT unit_label,physical_qty,reserved_qty,price_cents FROM products WHERE id=?').bind(productId).first()).toEqual({unit_label:'un',physical_qty:10,reserved_qty:2,price_cents:2350});
 });
});
