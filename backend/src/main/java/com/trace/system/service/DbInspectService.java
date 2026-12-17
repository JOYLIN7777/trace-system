package com.trace.system.service;

import com.trace.system.dto.db.DbColumnInfo;
import com.trace.system.dto.db.DbInspectReq;
import com.trace.system.dto.db.DbInspectResp;
import com.trace.system.dto.db.DbTableInfo;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/**
 * 数据库巡检服务：按项目代码配置的数据源连接数据库，读取真实表清单与表注释。
 * <p>
 * 仅支持 PostgreSQL 与 MySQL；只做只读元数据查询，超时 15 秒；Docker 部署时若配置为 localhost
 * 会自动回退尝试 host.docker.internal（访问宿主机上的数据库）。
 * <p>
 * 这里保留 JDBC 是必要的：数据源由用户在运行时提供（导入项目的 database.yml），不是本系统
 * 的固定数据源，无法绑定到静态 mapper-xml；系统自身数据表的所有访问均已收敛到 mapper-xml。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
public class DbInspectService {

    /** 连接与查询总超时（秒） */
    private static final long TOTAL_TIMEOUT_SECONDS = 15L;
    /** 最多返回的表数量 */
    private static final int MAX_TABLES = 500;
    /** 禁止出现在 JDBC 连接串中的危险参数（防止本地文件读取 / 反序列化） */
    private static final String[] FORBIDDEN_PARAMS = {
            "allowloadlocalinfile", "allowurlinlocalinfile", "autodeserialize", "queryinterceptors",
            "statementinterceptors", "socketfactory", "loggerfile", "allowmultiqueries", "userdefinedfunctions"
    };

    private static final ExecutorService POOL = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "db-inspect");
        t.setDaemon(true);
        return t;
    });

    /**
     * 读取数据库表清单。
     *
     * @param req 数据源信息
     * @return 巡检结果（失败时 ok=false 并带 error，不抛异常）
     */
    public DbInspectResp inspect(DbInspectReq req) {
        long start = System.currentTimeMillis();
        DbInspectResp resp = new DbInspectResp();
        if (req == null || req.getUrl() == null || req.getUrl().trim().isEmpty()) {
            resp.setOk(false);
            resp.setError("缺少数据库连接串（spring.datasource.url）");
            resp.setLatencyMs(System.currentTimeMillis() - start);
            return resp;
        }
        String rawUrl = req.getUrl().trim();
        String lower = rawUrl.toLowerCase(Locale.ROOT);
        String dbType;
        if (lower.startsWith("jdbc:postgresql:")) {
            dbType = "postgresql";
        } else if (lower.startsWith("jdbc:mysql:")) {
            dbType = "mysql";
        } else {
            resp.setOk(false);
            resp.setError("暂只支持 PostgreSQL 与 MySQL 的 JDBC 连接串");
            resp.setLatencyMs(System.currentTimeMillis() - start);
            return resp;
        }
        for (String bad : FORBIDDEN_PARAMS) {
            if (lower.contains(bad)) {
                resp.setOk(false);
                resp.setError("JDBC 连接串包含不支持的参数：" + bad);
                resp.setLatencyMs(System.currentTimeMillis() - start);
                return resp;
            }
        }
        resp.setDbType(dbType);
        String host = extractHost(rawUrl);
        resp.setHost(host);

        List<String> candidates = new ArrayList<>();
        candidates.add(rawUrl);
        if ("localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host)) {
            // 容器内 localhost 指向容器自身，追加访问宿主机的地址作为回退
            String dockerUrl = replaceHost(rawUrl, host, "host.docker.internal");
            if (!dockerUrl.equals(rawUrl)) {
                candidates.add(dockerUrl);
            }
        }

        final String password = req.getPassword() == null ? "" : req.getPassword();
        try {
            Future<DbInspectResp> future = POOL.submit(() -> connectAndInspect(candidates, dbType, req));
            DbInspectResp result = future.get(TOTAL_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            result.setLatencyMs(System.currentTimeMillis() - start);
            log.info("数据库巡检 host={} dbType={} dbName={} tables={} ok={} latencyMs={}",
                    result.getHost(), dbType, result.getDbName(),
                    result.getTables() == null ? 0 : result.getTables().size(), result.isOk(), result.getLatencyMs());
            return result;
        } catch (java.util.concurrent.TimeoutException e) {
            resp.setOk(false);
            resp.setError("连接数据库超时（" + TOTAL_TIMEOUT_SECONDS + " 秒），请检查数据库地址与端口是否可达");
        } catch (Exception e) {
            resp.setOk(false);
            resp.setError(sanitize(e.getMessage(), password));
        }
        resp.setLatencyMs(System.currentTimeMillis() - start);
        return resp;
    }

    /** 依次尝试候选地址，成功即返回 */
    private DbInspectResp connectAndInspect(List<String> candidates, String dbType, DbInspectReq req) {
        String lastError = "无法连接数据库";
        String lastHost = extractHost(candidates.get(0));
        for (String url : candidates) {
            DbInspectResp r = new DbInspectResp();
            r.setDbType(dbType);
            r.setHost(extractHost(url));
            try {
                loadDriver(dbType);
                Properties props = buildProps(dbType, req.getUsername(), req.getPassword());
                try (Connection conn = DriverManager.getConnection(url, props)) {
                    try {
                        conn.setReadOnly(true);
                    } catch (Exception ignored) {
                        // 部分驱动在连接后设置只读会抛异常，忽略即可（下面只执行 SELECT）
                    }
                    List<DbTableInfo> tables;
                    String dbName;
                    if ("postgresql".equals(dbType)) {
                        dbName = queryScalar(conn, "SELECT current_database()");
                        String schema = resolvePgSchema(req.getSchema(), url);
                        tables = listPostgresTables(conn, schema);
                    } else {
                        dbName = conn.getCatalog() != null ? conn.getCatalog() : queryScalar(conn, "SELECT DATABASE()");
                        String schema = (req.getSchema() != null && !req.getSchema().trim().isEmpty())
                                ? req.getSchema().trim() : dbName;
                        tables = listMysqlTables(conn, schema);
                    }
                    r.setDbName(dbName);
                    r.setTables(tables);
                    r.setOk(true);
                    return r;
                }
            } catch (Throwable e) {
                lastError = sanitize(e.getMessage(), req.getPassword());
                lastHost = extractHost(url);
            }
        }
        DbInspectResp fail = new DbInspectResp();
        fail.setDbType(dbType);
        fail.setHost(lastHost);
        fail.setOk(false);
        fail.setError(lastError);
        return fail;
    }

    private void loadDriver(String dbType) throws ClassNotFoundException {
        if ("postgresql".equals(dbType)) {
            Class.forName("org.postgresql.Driver");
        } else {
            Class.forName("com.mysql.cj.jdbc.Driver");
        }
    }

    private Properties buildProps(String dbType, String username, String password) {
        Properties props = new Properties();
        if (username != null && !username.isEmpty()) {
            props.setProperty("user", username);
        }
        if (password != null) {
            props.setProperty("password", password);
        }
        if ("postgresql".equals(dbType)) {
            props.setProperty("connectTimeout", "5");
            props.setProperty("loginTimeout", "5");
            props.setProperty("socketTimeout", "8");
            props.setProperty("ApplicationName", "trace-db-inspect");
        } else {
            props.setProperty("connectTimeout", "5000");
            props.setProperty("socketTimeout", "8000");
            // MySQL 8 默认 caching_sha2_password：非 SSL 连接首次认证需要允许取公钥，否则报 Public Key Retrieval is not allowed
            props.setProperty("allowPublicKeyRetrieval", "true");
        }
        return props;
    }

    private List<DbTableInfo> listPostgresTables(Connection conn, String schema) throws SQLException {
        String sql = "SELECT c.relname, COALESCE(obj_description(c.oid, 'pg_class'), '') AS cmt, "
                + "(SELECT count(*) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS cols "
                + "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                + "WHERE n.nspname = ? AND c.relkind IN ('r','p','v','m') ORDER BY c.relname LIMIT ?";
        List<DbTableInfo> list = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, schema);
            ps.setInt(2, MAX_TABLES);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String table = rs.getString(1);
                    list.add(new DbTableInfo(table, nullToEmpty(rs.getString(2)), rs.getInt(3),
                            listPostgresColumns(conn, schema, table)));
                }
            }
        }
        return list;
    }

    /** PostgreSQL 字段明细：名称、完整类型、注释、主键、可空 */
    private List<DbColumnInfo> listPostgresColumns(Connection conn, String schema, String table) {
        String sql = "SELECT a.attname, "
                + "format_type(a.atttypid, a.atttypmod), "
                + "COALESCE(col_description(a.attrelid, a.attnum), ''), "
                + "EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = a.attrelid AND a.attnum = ANY(i.indkey) AND i.indisprimary), "
                + "NOT a.attnotnull "
                + "FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace "
                + "WHERE n.nspname = ? AND c.relname = ? AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum";
        List<DbColumnInfo> cols = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, schema);
            ps.setString(2, table);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    cols.add(new DbColumnInfo(rs.getString(1), rs.getString(2), nullToEmpty(rs.getString(3)),
                            rs.getBoolean(4), rs.getBoolean(5)));
                }
            }
        } catch (SQLException ignored) {
            // 单表字段读取失败不影响表清单
        }
        return cols;
    }

    private List<DbTableInfo> listMysqlTables(Connection conn, String schema) throws SQLException {
        String sql = "SELECT t.TABLE_NAME, COALESCE(t.TABLE_COMMENT, ''), "
                + "(SELECT COUNT(*) FROM information_schema.COLUMNS c WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME) "
                + "FROM information_schema.TABLES t WHERE t.TABLE_SCHEMA = ? AND t.TABLE_TYPE IN ('BASE TABLE','VIEW') "
                + "ORDER BY t.TABLE_NAME LIMIT ?";
        List<DbTableInfo> list = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, schema);
            ps.setInt(2, MAX_TABLES);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String table = rs.getString(1);
                    list.add(new DbTableInfo(table, nullToEmpty(rs.getString(2)), rs.getInt(3),
                            listMysqlColumns(conn, schema, table)));
                }
            }
        }
        return list;
    }

    /** MySQL 字段明细：名称、完整类型、注释、主键、可空 */
    private List<DbColumnInfo> listMysqlColumns(Connection conn, String schema, String table) {
        String sql = "SELECT COLUMN_NAME, COLUMN_TYPE, COALESCE(COLUMN_COMMENT, ''), "
                + "CASE WHEN COLUMN_KEY = 'PRI' THEN 1 ELSE 0 END, "
                + "CASE WHEN IS_NULLABLE = 'YES' THEN 1 ELSE 0 END "
                + "FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION";
        List<DbColumnInfo> cols = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, schema);
            ps.setString(2, table);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    cols.add(new DbColumnInfo(rs.getString(1), rs.getString(2), nullToEmpty(rs.getString(3)),
                            rs.getInt(4) == 1, rs.getInt(5) == 1));
                }
            }
        } catch (SQLException ignored) {
            // 单表字段读取失败不影响表清单
        }
        return cols;
    }

    private String queryScalar(Connection conn, String sql) {
        try (PreparedStatement ps = conn.prepareStatement(sql); ResultSet rs = ps.executeQuery()) {
            if (rs.next()) {
                return rs.getString(1);
            }
        } catch (Exception ignored) {
            // 忽略，回退为空
        }
        return "";
    }

    private String resolvePgSchema(String reqSchema, String url) {
        if (reqSchema != null && !reqSchema.trim().isEmpty()) {
            return reqSchema.trim();
        }
        int q = url.indexOf('?');
        if (q > 0) {
            String query = url.substring(q + 1);
            for (String kv : query.split("&")) {
                int eq = kv.indexOf('=');
                if (eq > 0 && "currentSchema".equalsIgnoreCase(kv.substring(0, eq))) {
                    String v = kv.substring(eq + 1).trim();
                    if (!v.isEmpty()) {
                        int comma = v.indexOf(',');
                        return comma > 0 ? v.substring(0, comma) : v;
                    }
                }
            }
        }
        return "public";
    }

    private String extractHost(String url) {
        String rest = url.replaceFirst("(?i)^jdbc:(?:postgresql|mysql)://", "");
        int slash = rest.indexOf('/');
        String authority = slash >= 0 ? rest.substring(0, slash) : rest;
        int at = authority.lastIndexOf('@');
        if (at >= 0) {
            authority = authority.substring(at + 1);
        }
        int q = authority.indexOf('?');
        if (q >= 0) {
            authority = authority.substring(0, q);
        }
        int colon = authority.indexOf(':');
        String host = colon >= 0 ? authority.substring(0, colon) : authority;
        int comma = host.indexOf(',');
        if (comma >= 0) {
            host = host.substring(0, comma);
        }
        return host;
    }

    private String replaceHost(String url, String oldHost, String newHost) {
        int schemeEnd = url.indexOf("://");
        if (schemeEnd < 0) {
            return url;
        }
        String head = url.substring(0, schemeEnd + 3);
        String rest = url.substring(schemeEnd + 3);
        int at = rest.indexOf('@');
        String userInfo = "";
        if (at >= 0) {
            userInfo = rest.substring(0, at + 1);
            rest = rest.substring(at + 1);
        }
        int slash = rest.indexOf('/');
        String authority = slash >= 0 ? rest.substring(0, slash) : rest;
        String tail = slash >= 0 ? rest.substring(slash) : "";
        int colon = authority.indexOf(':');
        String portPart = colon >= 0 ? authority.substring(colon) : "";
        return head + userInfo + newHost + portPart + tail;
    }

    private String sanitize(String msg, String password) {
        String s = msg == null ? "连接数据库失败" : msg;
        if (password != null && !password.isEmpty()) {
            s = s.replace(password, "***");
        }
        s = s.replaceAll("(?i)(password=)[^&;\\s]+", "$1***");
        if (s.length() > 300) {
            s = s.substring(0, 300) + "…";
        }
        return s;
    }

    private String nullToEmpty(String s) {
        return s == null ? "" : s.trim();
    }
}
