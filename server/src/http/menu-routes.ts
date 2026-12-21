import { Router } from 'express';
import { MenuManagementService } from '../application/menu-management.service.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';

export function createMenuRouter(service: MenuManagementService): Router {
  const router = Router();

  router.get('/owner/menu', (request, response) => {
    const branchId = typeof request.query['branchId'] === 'string' ? request.query['branchId'] : undefined;
    response.json(service.catalog(readCookie(request, SESSION_COOKIE), branchId));
  });
  router.get('/owner/menu/published', (request, response) => {
    const branchId = typeof request.query['branchId'] === 'string' ? request.query['branchId'] : undefined;
    response.json(service.publishedCatalog(readCookie(request, SESSION_COOKIE), branchId));
  });
  router.post('/owner/menu/menus', (request, response) => response.status(201).json({ menu: service.createMenu(readCookie(request, SESSION_COOKIE), request.body) }));
  router.patch('/owner/menu/menus/:menuId', (request, response) => response.json({ menu: service.updateMenu(readCookie(request, SESSION_COOKIE), request.params['menuId'], request.body) }));
  router.delete('/owner/menu/menus/:menuId', (request, response) => { service.deleteMenu(readCookie(request, SESSION_COOKIE), request.params['menuId']); response.status(204).send(); });
  router.post('/owner/menu/categories', (request, response) => response.status(201).json({ category: service.createCategory(readCookie(request, SESSION_COOKIE), request.body) }));
  router.patch('/owner/menu/categories/:categoryId', (request, response) => response.json({ category: service.updateCategory(readCookie(request, SESSION_COOKIE), request.params['categoryId'], request.body) }));
  router.delete('/owner/menu/categories/:categoryId', (request, response) => { service.deleteCategory(readCookie(request, SESSION_COOKIE), request.params['categoryId']); response.status(204).send(); });
  router.post('/owner/menu/products', (request, response) => response.status(201).json({ product: service.createProduct(readCookie(request, SESSION_COOKIE), request.body) }));
  router.patch('/owner/menu/products/:productId', (request, response) => response.json({ product: service.updateProduct(readCookie(request, SESSION_COOKIE), request.params['productId'], request.body) }));
  router.delete('/owner/menu/products/:productId', (request, response) => { service.deleteProduct(readCookie(request, SESSION_COOKIE), request.params['productId']); response.status(204).send(); });
  return router;
}
