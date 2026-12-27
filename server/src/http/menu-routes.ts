import { execute } from './execute.ts';
import { Router } from 'express';
import { MenuManagementService } from '../application/menu-management.service.ts';
import { readCookie, SESSION_COOKIE } from './cookies.ts';

export function createMenuRouter(service: MenuManagementService): Router {
  const router = Router();

  router.get('/owner/menu', async (request, response) => {
    const branchId = typeof request.query['branchId'] === 'string' ? request.query['branchId'] : undefined;
    response.json(
      await execute(request, 'catalog', () => service.catalog(readCookie(request, SESSION_COOKIE), branchId)),
    );
  });
  router.get('/owner/menu/published', async (request, response) => {
    const branchId = typeof request.query['branchId'] === 'string' ? request.query['branchId'] : undefined;
    response.json(
      await execute(request, 'publishedCatalog', () =>
        service.publishedCatalog(readCookie(request, SESSION_COOKIE), branchId),
      ),
    );
  });
  router.post('/owner/menu/menus', async (request, response) =>
    response
      .status(201)
      .json({
        menu: await execute(request, 'createMenu', () =>
          service.createMenu(readCookie(request, SESSION_COOKIE), request.body),
        ),
      }),
  );
  router.patch('/owner/menu/menus/:menuId', async (request, response) =>
    response.json({
      menu: await execute(request, 'updateMenu', () =>
        service.updateMenu(readCookie(request, SESSION_COOKIE), request.params['menuId'], request.body),
      ),
    }),
  );
  router.delete('/owner/menu/menus/:menuId', async (request, response) => {
    await execute(request, 'deleteMenu', () =>
      service.deleteMenu(readCookie(request, SESSION_COOKIE), request.params['menuId']),
    );
    response.status(204).send();
  });
  router.post('/owner/menu/categories', async (request, response) =>
    response
      .status(201)
      .json({
        category: await execute(request, 'createCategory', () =>
          service.createCategory(readCookie(request, SESSION_COOKIE), request.body),
        ),
      }),
  );
  router.patch('/owner/menu/categories/:categoryId', async (request, response) =>
    response.json({
      category: await execute(request, 'updateCategory', () =>
        service.updateCategory(
          readCookie(request, SESSION_COOKIE),
          request.params['categoryId'],
          request.body,
        ),
      ),
    }),
  );
  router.delete('/owner/menu/categories/:categoryId', async (request, response) => {
    await execute(request, 'deleteCategory', () =>
      service.deleteCategory(readCookie(request, SESSION_COOKIE), request.params['categoryId']),
    );
    response.status(204).send();
  });
  router.post('/owner/menu/products', async (request, response) =>
    response
      .status(201)
      .json({
        product: await execute(request, 'createProduct', () =>
          service.createProduct(readCookie(request, SESSION_COOKIE), request.body),
        ),
      }),
  );
  router.patch('/owner/menu/products/:productId', async (request, response) =>
    response.json({
      product: await execute(request, 'updateProduct', () =>
        service.updateProduct(readCookie(request, SESSION_COOKIE), request.params['productId'], request.body),
      ),
    }),
  );
  router.delete('/owner/menu/products/:productId', async (request, response) => {
    await execute(request, 'deleteProduct', () =>
      service.deleteProduct(readCookie(request, SESSION_COOKIE), request.params['productId']),
    );
    response.status(204).send();
  });
  return router;
}
