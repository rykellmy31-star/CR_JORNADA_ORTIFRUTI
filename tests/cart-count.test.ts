import {describe,expect,it} from 'vitest';
import {countCartItems,removeCartSelection,unitQuantityRules,isValidUnitQuantity,changeUnitQuantity,stockQuantityLimit} from '../src/shared/cart';

describe('contagem de itens na cesta por produto diferente',()=>{
 it('conta quatro produtos, sem somar gramas nem unidades',()=>{
  const cart=[
   {product:{id:'banana'},purchaseMode:'weight',quantity:400},
   {product:{id:'abacaxi'},purchaseMode:'weight',quantity:300},
   {product:{id:'beterraba'},purchaseMode:'unit',quantity:2},
   {product:{id:'melancia'},purchaseMode:'unit',quantity:1},
  ];
  expect(countCartItems(cart)).toBe(4);
  expect(cart.reduce((total,line)=>total+line.quantity,0)).toBe(703);
 });
 it('não conta duas opções de compra do mesmo produto como dois itens',()=>{
  expect(countCartItems([
   {product:{id:'banana'},purchaseMode:'weight',quantity:400},
   {product:{id:'banana'},purchaseMode:'unit',quantity:2},
  ])).toBe(1);
 });
 it('atualiza o indicador quando a cesta fica vazia',()=>{
  expect(countCartItems([])).toBe(0);
  expect(countCartItems([{product:{id:'banana'},quantity:100}])).toBe(1);
 });
});


describe('botão Remover da cesta',()=>{
 it('remove o item completo sem precisar reduzir 12 unidades uma por uma',()=>{
  const banana={product:{id:'banana'},purchaseMode:'unit',quantity:12};
  const melancia={product:{id:'melancia'},purchaseMode:'unit',quantity:1};
  const updated=removeCartSelection([banana,melancia],banana);
  expect(updated).toEqual([melancia]);
  expect(countCartItems(updated)).toBe(1);
 });
 it('remove somente a modalidade selecionada, preservando outras do mesmo produto',()=>{
  const peso={product:{id:'banana'},purchaseMode:'weight',quantity:400};
  const unidades={product:{id:'banana'},purchaseMode:'unit',quantity:2};
  expect(removeCartSelection([peso,unidades],peso)).toEqual([unidades]);
 });
 it('permite esvaziar a cesta e zera o contador',()=>{
  const item={product:{id:'banana'},purchaseMode:'weight',quantity:400};
  const updated=removeCartSelection([item],item);
  expect(updated).toEqual([]);
  expect(countCartItems(updated)).toBe(0);
 });
 it('preserva outra embalagem do mesmo produto',()=>{
  const cartela={product:{id:'ovos'},variant:{id:'30'},purchaseMode:'variants',quantity:1};
  const duzia={product:{id:'ovos'},variant:{id:'12'},purchaseMode:'variants',quantity:2};
  expect(removeCartSelection([cartela,duzia],cartela)).toEqual([duzia]);
 });
});

describe('quantidade de produtos por unidade',()=>{
 it('respeita o incremento de 10 cadastrado mesmo com mínimo 1',()=>{
  const rules=unitQuantityRules({sale_mode:'unit',min_qty:1,step_qty:10});
  expect(rules).toEqual({minimum:10,step:10});
  expect(isValidUnitQuantity(1,rules)).toBe(false);
  expect(isValidUnitQuantity(10,rules)).toBe(true);
  expect(changeUnitQuantity(10,1,rules)).toBe(20);
  expect(changeUnitQuantity(10,-1,rules)).toBe(10);
  expect(changeUnitQuantity(11,1,rules)).toBe(20);
 });
 it('permite uma unidade quando o incremento cadastrado é um',()=>{
  const rules=unitQuantityRules({sale_mode:'unit',min_qty:1,step_qty:1});
  expect(isValidUnitQuantity(1,rules)).toBe(true);
  expect(changeUnitQuantity(1,1,rules)).toBe(2);
 });
 it('alinha o mínimo ao múltiplo aceito pelo servidor e preserva a venda mista',()=>{
  expect(unitQuantityRules({sale_mode:'unit',min_qty:3,step_qty:2})).toEqual({minimum:4,step:2});
  expect(unitQuantityRules({sale_mode:'weight',min_qty:100,step_qty:50})).toEqual({minimum:1,step:1});
  expect(unitQuantityRules({sale_mode:'variants',min_qty:10,step_qty:10})).toEqual({minimum:1,step:1});
 });
});


describe('limites de estoque na cesta',()=>{
 it('limita dez chocolates, desconta as unidades já adicionadas e falha sem dados de estoque',()=>{
  const product={id:'choc',sale_mode:'unit',min_qty:1,step_qty:1,stock_key:'product:choc',stock_available:10,stock_cost:1};
  const line={product,purchaseMode:'unit',quantity:1};
  expect(stockQuantityLimit([],line)).toBe(10);
  expect(stockQuantityLimit([{...line,quantity:7}],line)).toBe(3);
  expect(stockQuantityLimit([{...line,quantity:10}],line)).toBe(0);
  expect(stockQuantityLimit([],{...line,product:{id:'unknown'}})).toBe(0);
 });
 it('compartilha estoque entre kg e unidades e arredonda pelo incremento',()=>{
  const product={id:'dual',sale_mode:'weight',min_qty:100,step_qty:50,unit_weight_grams:160,stock_key:'product:dual',stock_available:1000,stock_cost:1};
  const weight={product,purchaseMode:'weight',quantity:500};
  const unit={product,purchaseMode:'unit',quantity:2};
  expect(stockQuantityLimit([weight],unit)).toBe(3);
  expect(stockQuantityLimit([unit],weight)).toBe(650);
 });
 it('desconta embalagens de um mesmo pool e personalizações do mesmo produto',()=>{
  const a={product:{id:'a',sale_mode:'variants'},variant:{stock_key:'pool:p',stock_available:30,stock_cost:12},purchaseMode:'variants',quantity:2};
  const b={product:{id:'b',sale_mode:'variants'},variant:{stock_key:'pool:p',stock_available:30,stock_cost:6},purchaseMode:'variants',quantity:1};
  expect(stockQuantityLimit([a],b)).toBe(1);
  expect(stockQuantityLimit([a,b],b)).toBe(0);
 });
});
