UPDATE products SET unit_label='un' WHERE sale_mode='unit' AND LOWER(TRIM(unit_label)) IN ('kg','g','quilo','quilos','quilograma','quilogramas','grama','gramas');
