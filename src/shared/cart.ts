import {customSelectionKey,type CustomSelection} from './custom-product';
/**
 * Conta quantos produtos diferentes há na cesta, não a soma das quantidades.
 * Um produto de 400 g conta como 1 item; duas unidades da mesma beterraba
 * continuam sendo 1 item. A mesma mercadoria escolhida por kg e unidade
 * também conta apenas uma vez para o indicador da cesta.
 */
export function countCartItems<T extends { product: { id: string } }>(
  cart: readonly T[],
): number {
  return new Set(cart.map((line) => line.product.id)).size;
}

/**
 * Remove apenas a modalidade/embalagem selecionada no carrinho, sem
 * interferir no mesmo produto adicionado em outra forma de venda.
 */
export function removeCartSelection<
  T extends { product: { id: string }; variant?: { id: string } | null; purchaseMode: string; customization?:CustomSelection }
>(cart: readonly T[], target: T): T[] {
  return cart.filter(line =>
    line.product.id !== target.product.id ||
    (line.variant?.id ?? '') !== (target.variant?.id ?? '') ||
    line.purchaseMode !== target.purchaseMode || customSelectionKey(line.customization)!==customSelectionKey(target.customization)
  );
}

/** Produtos vendidos exclusivamente por unidade seguem as mesmas regras do servidor.
 * Venda mista por unidade e embalagens preservam o incremento de uma unidade.
 */
export function unitQuantityRules(product:{sale_mode?:string;min_qty?:unknown;step_qty?:unknown}) {
  const positive=(v:unknown)=>{const n=Number(v);return Number.isSafeInteger(n)&&n>0?n:1;};
  const step=product.sale_mode==='unit'?positive(product.step_qty):1;
  const min=product.sale_mode==='unit'?positive(product.min_qty):1;
  return {minimum:Math.ceil(min/step)*step,step};
}
export function isValidUnitQuantity(quantity:number,rules:{minimum:number;step:number}) {
  return Number.isSafeInteger(quantity)&&quantity>=rules.minimum&&quantity%rules.step===0;
}
export function changeUnitQuantity(quantity:number,delta:number,rules:{minimum:number;step:number}) {
  if(!Number.isSafeInteger(quantity)||quantity<rules.minimum)return rules.minimum;
  const rounded=delta>0?Math.floor(quantity/rules.step)*rules.step:Math.ceil(quantity/rules.step)*rules.step;
  return Math.max(rules.minimum,rounded+delta*rules.step);
}


export const STOCK_LIMIT_MESSAGE='Quantidade máxima disponível em estoque atingida.';
type StockLine={product:any;variant?:any;purchaseMode:string;quantity:number};
function stockBucket(line:StockLine){
 const source=line.purchaseMode==='variants'?line.variant:line.product;
 const available=Number(source?.stock_available),baseCost=Number(source?.stock_cost);
 const cost=baseCost*(line.purchaseMode==='unit'&&line.product.sale_mode==='weight'?Number(line.product.unit_weight_grams):1);
 if(typeof source?.stock_key!=='string'||!Number.isSafeInteger(available)||available<0||!Number.isSafeInteger(cost)||cost<=0)return null;
 return {key:source.stock_key,available,cost};
}
/** Quantidade adicional possível, descontando todas as linhas do mesmo estoque. */
export function stockQuantityLimit(cart:readonly StockLine[],line:StockLine){
 const target=stockBucket(line);if(!target)return 0;
 let remaining=target.available;
 for(const item of cart){const bucket=stockBucket(item);if(bucket&&bucket.key===target.key){const used=bucket.cost*item.quantity;if(!Number.isSafeInteger(used)||used<0)return 0;remaining-=used;}}
 const step=line.purchaseMode==='weight'?Math.max(1,Number(line.product.step_qty)||50):unitQuantityRules(line.product).step;
 const minimum=line.purchaseMode==='weight'?Math.max(1,Number(line.product.min_qty)||100):unitQuantityRules(line.product).minimum;
 const max=Math.max(0,Math.floor(remaining/target.cost/step)*step);
 return max>=minimum?max:0;
}
